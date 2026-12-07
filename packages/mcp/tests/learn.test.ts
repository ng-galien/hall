import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it, vi } from "vitest";
import { createWorkspaceMcp, WorkspaceClient } from "../src/server.js";

// @verifies-requirement HALL-FR-WSP-470
// @verifies-requirement HALL-FR-WSP-480
it("teaches the current capabilities without reading instance data and maps unknown topics", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Guide must not read Hall data"));
  const server = createWorkspaceMcp(new WorkspaceClient("https://hall.example"));
  const client = new Client({ name: "guide-test", version: "1" });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  try {
    expect((await client.listTools()).tools.map((tool) => tool.name)).toContain("hall_learn");
    const overview = await client.callTool({ name: "hall_learn", arguments: {} });
    expect(overview.isError).not.toBe(true);
    expect(JSON.stringify(overview)).toContain("workspace_discover");
    expect(JSON.stringify(overview)).toContain("Windows private storage");
    for (const topic of ["connection", "model", "documents", "markdown", "configuration", "meetings", "protocol"]) {
      const learned = await client.callTool({ name: "hall_learn", arguments: { topic } });
      expect(learned.isError).not.toBe(true);
      expect(JSON.stringify(learned)).toContain(topic);
    }
    const overviewText = JSON.parse((overview.content as Array<{ text: string }>)[0]!.text) as {
      topics: Array<{ topic: string }>;
    };
    expect(overviewText.topics.map((entry) => entry.topic)).toContain("markdown");
    const markdown = JSON.stringify(await client.callTool({ name: "hall_learn", arguments: { topic: "markdown" } }));
    expect(markdown).toContain("::image[");
    expect(markdown).toContain(":resource[");
    expect(markdown).toContain("::resource-embed[");
    expect(markdown).toContain("++underline++");
    expect(markdown).toContain("resource.create-editor-asset");
    expect(markdown).toContain("/api/resources?path=");
    expect(markdown).toContain("image/jpeg");
    expect(markdown).toContain("resource.update-content");
    expect(markdown).not.toContain("::generated-content");
    expect(markdown).not.toContain("::meeting-notice");
    const protocol = JSON.stringify(await client.callTool({ name: "hall_learn", arguments: { topic: "protocol" } }));
    expect(protocol).toContain("localPath");
    expect(protocol).toContain("25 MiB");
    const documents = JSON.stringify(await client.callTool({ name: "hall_learn", arguments: { topic: "documents" } }));
    expect(documents).toContain("resource.update-metadata");
    expect(documents).toContain("#RRGGBB");
    expect(JSON.stringify(await client.callTool({ name: "hall_learn", arguments: { topic: "missing" } }))).toContain(
      "unknownTopic",
    );
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await client.close();
    await server.close();
    fetch.mockRestore();
  }
});
