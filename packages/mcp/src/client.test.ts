import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { afterEach, expect, it, vi } from "vitest";
import { describeAction, workspaceActions } from "./actions.js";
import { maximumTransferBytes, stdioMaxBufferBytes, WorkspaceClient } from "./client.js";
import { createWorkspaceMcp } from "./server.js";

afterEach(() => vi.unstubAllGlobals());
it("confines requests and session credentials before fetching", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const client = new WorkspaceClient("https://hall.example", "secret");
  for (const href of [
    "https://other.example/api/resources",
    "/api/users",
    "/api/resources/../../users",
    "https://user:pass@hall.example/api/resources",
    "/api/resources/%2fusers",
  ])
    await expect(client.read(href)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  expect(() => new WorkspaceClient("http://remote.example")).toThrow();
});
it("provides an input schema for every supported action and classifies file operations", () => {
  for (const name of Object.keys(workspaceActions) as (keyof typeof workspaceActions)[])
    expect(describeAction(name).inputSchema).toBeDefined();
  expect(describeAction("resource.create-document").fileRequired).toBe(true);
  expect(describeAction("resource.update-content").fileRequired).toBe(false);
});
it("refuses unadvertised actions without sending a mutation", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ actions: [] }), { headers: { "content-type": "application/json" } }),
    );
  vi.stubGlobal("fetch", fetch);
  await expect(
    new WorkspaceClient("https://hall.example").execute("/api/resources", "resource.delete", {}),
  ).rejects.toThrow("unavailable");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("uploads exact 25 MiB localPath on stdio, refuses > 25 MiB / invalid paths, and rejects localPath over HTTP", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hall-mcp-upload-"));
  try {
    const exact25Path = join(dir, "rapport-25mib.pdf");
    await writeFile(exact25Path, Buffer.alloc(maximumTransferBytes, 0x25));

    const tooLargePath = join(dir, "huge.pdf");
    await writeFile(tooLargePath, Buffer.alloc(maximumTransferBytes + 1));

    const fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") {
        return new Response(
          JSON.stringify({
            actions: [{ name: "resource.create-document", method: "POST", href: "/api/resources/documents" }],
          }),
          { headers: { "content-type": "application/json" } },
        );
      }
      const form = init.body as FormData;
      const uploaded = form.get("file") as File;
      return new Response(
        JSON.stringify({ uploadedName: uploaded.name, uploadedType: uploaded.type, size: uploaded.size }),
        {
          headers: { "content-type": "application/json" },
        },
      );
    });
    vi.stubGlobal("fetch", fetch);

    // Local stdio client succeeds at exact 25 MiB with localPath and infers name & mediaType
    const localClient = new WorkspaceClient("https://hall.example", "secret", { allowLocalFiles: true });
    const created = await localClient.execute(
      "/api/resources",
      "resource.create-document",
      { path: "affaires" },
      { localPath: exact25Path },
    );
    expect(created).toEqual({
      uploadedName: "rapport-25mib.pdf",
      uploadedType: "application/pdf",
      size: maximumTransferBytes,
    });

    // Local file at 25 MiB + 1 byte is rejected with a clear message naming the 25 MiB limit
    await expect(
      localClient.execute(
        "/api/resources",
        "resource.create-document",
        { path: "affaires" },
        { localPath: tooLargePath },
      ),
    ).rejects.toThrow("25 MiB");

    // Relative path, directory, and missing file are cleanly rejected
    await expect(
      localClient.execute("/api/resources", "resource.create-document", { path: "affaires" }, { localPath: "rel.pdf" }),
    ).rejects.toThrow("absolute path");
    await expect(
      localClient.execute("/api/resources", "resource.create-document", { path: "affaires" }, { localPath: dir }),
    ).rejects.toThrow("regular file");
    await expect(
      localClient.execute(
        "/api/resources",
        "resource.create-document",
        { path: "affaires" },
        { localPath: join(dir, "missing.pdf") },
      ),
    ).rejects.toThrow("not found");

    // HTTP client (allowLocalFiles: false) refuses localPath
    const httpClient = new WorkspaceClient("https://hall.example", "secret");
    await expect(
      httpClient.execute(
        "/api/resources",
        "resource.create-document",
        { path: "affaires" },
        { localPath: exact25Path },
      ),
    ).rejects.toThrow("local stdio");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("handles an exact 25 MiB base64 JSON-RPC frame over StdioServerTransport and stays alive after > 25 MiB", async () => {
  const fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
    if (!init?.method || init.method === "GET") {
      return new Response(
        JSON.stringify({
          actions: [{ name: "resource.create-document", method: "POST", href: "/api/resources/documents" }],
        }),
        { headers: { "content-type": "application/json" } },
      );
    }
    const form = init.body as FormData;
    const uploaded = form.get("file") as File;
    return new Response(JSON.stringify({ size: uploaded.size }), {
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetch);

  const input = new PassThrough();
  const output = new PassThrough();
  const lines: string[] = [];
  let pending = "";
  output.on("data", (chunk: Buffer) => {
    pending += chunk.toString("utf8");
    const parts = pending.split("\n");
    pending = parts.pop() ?? "";
    for (const part of parts) if (part.trim()) lines.push(part);
  });

  const server = createWorkspaceMcp(new WorkspaceClient("https://hall.example", "secret", { allowLocalFiles: true }), {
    allowLocalFiles: true,
  });
  const transport = new StdioServerTransport(input, output, { maxBufferSize: stdioMaxBufferBytes });
  await server.connect(transport);

  const sendRpc = async (message: Record<string, unknown>) => {
    const before = lines.length;
    input.write(`${JSON.stringify(message)}\n`);
    for (let i = 0; i < 400 && lines.length === before; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return JSON.parse(lines[before]!);
  };

  try {
    await sendRpc({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    });
    input.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

    // Exact 25 MiB file (34 952 536 bytes base64) — previously killed the 10 MiB default stdio ReadBuffer silently
    const exact25Mib = Buffer.alloc(maximumTransferBytes, 0x41);
    const okResp = await sendRpc({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "workspace_execute",
        arguments: {
          href: "/api/resources",
          action: "resource.create-document",
          input: { path: "" },
          file: { name: "25mib.pdf", mediaType: "application/pdf", base64: exact25Mib.toString("base64") },
        },
      },
    });
    expect(okResp.result?.isError).not.toBe(true);
    expect(JSON.parse(okResp.result.content[0].text)).toEqual({ size: maximumTransferBytes });

    // Over-limit 25 MiB + 1 byte file returns a readable error and keeps the connector alive
    const overLimit = Buffer.alloc(maximumTransferBytes + 1, 0x42);
    const errResp = await sendRpc({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "workspace_execute",
        arguments: {
          href: "/api/resources",
          action: "resource.create-document",
          input: { path: "" },
          file: { name: "over.pdf", mediaType: "application/pdf", base64: overLimit.toString("base64") },
        },
      },
    });
    expect(errResp.result?.isError).toBe(true);
    expect(errResp.result.content[0].text).toContain("25 MiB");

    // Passing both localPath and base64 is rejected by strict union schema
    const ambiguousResp = await sendRpc({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "workspace_execute",
        arguments: {
          href: "/api/resources",
          action: "resource.create-document",
          input: { path: "" },
          file: { name: "x.pdf", base64: "QQ==", localPath: "/tmp/x.pdf" },
        },
      },
    });
    expect(ambiguousResp.result?.isError || ambiguousResp.error).toBeTruthy();

    // Connector is still alive after refusing oversized / invalid inputs
    const aliveResp = await sendRpc({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "hall_learn", arguments: { topic: "markdown" } },
    });
    expect(aliveResp.result?.isError).not.toBe(true);
  } finally {
    await server.close();
  }
});
