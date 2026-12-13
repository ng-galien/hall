import { open } from "node:fs/promises";
import { basename, extname, isAbsolute } from "node:path";
import { sirenActionSchema } from "@hall/api-contract";
import { z } from "zod";
import { describeAction, type HallAction, hallActions } from "./actions.js";

const representationSchema = z.object({ actions: z.array(sirenActionSchema).optional() }).passthrough();

export const maximumTransferBytes = 25 * 1024 * 1024;
const maximumBase64Chars = Math.ceil(maximumTransferBytes / 3) * 4;
/** Stdio JSON-RPC buffer size: holds a 25 MiB base64 payload (~33.3 MiB) plus envelope and over-limit errors up to ~48 MiB raw. */
export const stdioMaxBufferBytes = 64 * 1024 * 1024;

export const uploadSchema = z
  .object({
    name: z.string().min(1).max(255),
    base64: z.string(),
    mediaType: z.string().default("application/octet-stream"),
  })
  .strict();
export const localPathUploadSchema = z
  .object({
    localPath: z.string().min(1),
    name: z.string().min(1).max(255).optional(),
    mediaType: z.string().min(1).optional(),
  })
  .strict();
export const localUploadSchema = z.union([uploadSchema, localPathUploadSchema]);
export type Upload = z.infer<typeof localUploadSchema>;

export interface CloudflareAccessCredentials {
  clientId: string;
  clientSecret: string;
}

export interface WorkspaceClientOptions {
  allowInternalHttp?: boolean;
  allowLocalFiles?: boolean;
  accessToken?: string;
  refreshAccessToken?: () => Promise<string>;
  cloudflareAccess?: CloudflareAccessCredentials;
}

export function cloudflareAccessFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): CloudflareAccessCredentials | undefined {
  const clientId = env.HALL_CF_ACCESS_CLIENT_ID?.trim();
  const clientSecret = env.HALL_CF_ACCESS_CLIENT_SECRET?.trim();
  if (!clientId && !clientSecret) return undefined;
  if (!clientId || !clientSecret) {
    throw new Error("HALL_CF_ACCESS_CLIENT_ID and HALL_CF_ACCESS_CLIENT_SECRET must be configured together.");
  }
  return { clientId, clientSecret };
}

const mediaTypesByExtension: Readonly<Record<string, string>> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".geojson": "application/geo+json",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".odt": "application/vnd.oasis.opendocument.text",
  ".ods": "application/vnd.oasis.opendocument.spreadsheet",
  ".zip": "application/zip",
};

function inferMediaType(fileName: string): string {
  const ext = extname(fileName).toLowerCase();
  return mediaTypesByExtension[ext] ?? "application/octet-stream";
}

function sizeLimitError(bytes: number): Error {
  const mib = (bytes / (1024 * 1024)).toFixed(1);
  return new Error(`File exceeds the 25 MiB transfer limit (received ${mib} MiB).`);
}

async function readBoundedLocalFile(localPath: string): Promise<Buffer> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(localPath, "r");
  } catch {
    throw new Error(`Local file not found or unreadable: ${localPath}`);
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      throw new Error(`localPath must point to a regular file: ${localPath}`);
    }
    if (info.size > maximumTransferBytes) {
      throw sizeLimitError(info.size);
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const chunkSize = 1024 * 1024;
    while (true) {
      const remaining = maximumTransferBytes + 1 - total;
      const toRead = Math.min(chunkSize, remaining);
      const buffer = Buffer.allocUnsafe(toRead);
      const { bytesRead } = await handle.read(buffer, 0, toRead, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maximumTransferBytes) {
        throw sizeLimitError(total);
      }
      chunks.push(bytesRead === toRead ? buffer : buffer.subarray(0, bytesRead));
    }
    return chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, total);
  } finally {
    await handle.close();
  }
}

async function resolveUpload(
  file: Upload,
  allowLocalFiles: boolean,
): Promise<{ name: string; mediaType: string; bytes: Buffer }> {
  if ("localPath" in file) {
    if (!allowLocalFiles) {
      throw new Error(
        "Local file paths (localPath) are only available on the local stdio connector; pass canonical base64 instead.",
      );
    }
    if (!isAbsolute(file.localPath)) {
      throw new Error("localPath must be an absolute path to a local file.");
    }
    const bytes = await readBoundedLocalFile(file.localPath);
    const name = file.name ?? basename(file.localPath);
    if (!name || name.length > 255) {
      throw new Error("File name must be between 1 and 255 characters.");
    }
    return { name, mediaType: file.mediaType ?? inferMediaType(name), bytes };
  }

  if (file.base64.length > maximumBase64Chars) {
    const approxBytes = Math.floor((file.base64.length * 3) / 4);
    throw sizeLimitError(Math.max(approxBytes, maximumTransferBytes + 1));
  }
  const bytes = Buffer.from(file.base64, "base64");
  if (bytes.length > maximumTransferBytes) {
    throw sizeLimitError(bytes.length);
  }
  if (bytes.toString("base64") !== file.base64) {
    throw new Error("File must be canonical base64, at most 25 MiB.");
  }
  return { name: file.name, mediaType: file.mediaType, bytes };
}

export class WorkspaceClient {
  private readonly base: URL;
  private readonly allowLocalFiles: boolean;
  private accessToken?: string;
  private readonly refreshAccessToken?: () => Promise<string>;
  private readonly cloudflareAccess?: CloudflareAccessCredentials;
  private refreshing?: Promise<string>;

  constructor(
    baseUrl: string,
    private readonly session?: string,
    options: boolean | WorkspaceClientOptions = false,
  ) {
    const allowInternalHttp = typeof options === "boolean" ? options : (options.allowInternalHttp ?? false);
    this.allowLocalFiles = typeof options === "boolean" ? false : (options.allowLocalFiles ?? false);
    this.accessToken = typeof options === "boolean" ? undefined : options.accessToken;
    this.refreshAccessToken = typeof options === "boolean" ? undefined : options.refreshAccessToken;
    this.cloudflareAccess = typeof options === "boolean" ? undefined : options.cloudflareAccess;
    this.base = new URL(baseUrl);
    if (this.base.username || this.base.password || this.base.pathname !== "/" || this.base.search || this.base.hash)
      throw new Error("HALL_URL must be an origin without credentials or path");
    if (
      this.base.protocol !== "https:" &&
      !(allowInternalHttp && this.base.protocol === "http:") &&
      !(this.base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(this.base.hostname))
    )
      throw new Error("Hall requires HTTPS except on loopback");
  }

  private url(href: string): URL {
    const url = new URL(href, this.base);
    if (
      url.origin !== this.base.origin ||
      url.username ||
      url.password ||
      !/^\/api\/(resources|council-business|templates|settings|mail|mail-recipient-groups|council-meetings|todos|agenda)(\/|$)/.test(
        url.pathname,
      )
    )
      throw new Error(
        "Only workspace, configuration, mail, todo or agenda URLs on the configured Hall instance are allowed",
      );
    if (/%2f|%5c|%2e/i.test(url.pathname) || url.hash) throw new Error("Invalid workspace URL");
    return url;
  }

  private async renewAccessToken(): Promise<string | undefined> {
    if (!this.refreshAccessToken) return undefined;
    if (!this.refreshing) {
      this.refreshing = this.refreshAccessToken()
        .then((nextToken) => {
          this.accessToken = nextToken;
          return nextToken;
        })
        .finally(() => {
          this.refreshing = undefined;
        });
    }
    return this.refreshing;
  }

  private async request(href: string, init: RequestInit = {}, timeoutMs = 30000) {
    const attempt = async () => {
      const headers = new Headers(init.headers);
      headers.set("Accept", "application/vnd.siren+json, application/json");
      if (this.accessToken) headers.set("Authorization", `Bearer ${this.accessToken}`);
      else if (this.session) headers.set("Cookie", `hall_session=${encodeURIComponent(this.session)}`);
      if (this.cloudflareAccess) {
        headers.set("CF-Access-Client-Id", this.cloudflareAccess.clientId);
        headers.set("CF-Access-Client-Secret", this.cloudflareAccess.clientSecret);
      }
      return fetch(this.url(href), {
        ...init,
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    };
    let response = await attempt();
    if (response.status === 401 && this.refreshAccessToken) {
      await response.text().catch(() => undefined);
      await this.renewAccessToken();
      response = await attempt();
    }
    if (!response.ok) {
      const problem = await response.text();
      throw new Error(
        `Hall HTTP ${response.status}: ${problem.slice(0, 8000)}${response.status === 401 ? " Reconnect in a private terminal with hall-workspace-mcp login --url <Hall origin> (or --oauth)." : ""}`,
      );
    }
    return response;
  }

  async read(href: string): Promise<unknown> {
    const response = await this.request(href);
    if (!response.headers.get("content-type")?.includes("json"))
      throw new Error("Use workspace_read_binary for binary content");
    const value: unknown = await response.json();
    return value;
  }

  async execute(href: string, name: HallAction, input: Record<string, unknown>, file?: Upload): Promise<unknown> {
    const entity = representationSchema.parse(await this.read(href));
    const action = entity.actions?.find((candidate) => candidate.name === name);
    if (!action)
      throw new Error(
        "Action unavailable in the current Hall representation. Refresh the resource and inspect its capabilities.",
      );
    const contextualInput = { ...input };
    for (const field of action.fields ?? []) {
      if (field.value === undefined) continue;
      if (
        field.type === "hidden" &&
        contextualInput[field.name] !== undefined &&
        contextualInput[field.name] !== field.value
      )
        throw new Error(`Conflicting action context: ${field.name}`);
      if (contextualInput[field.name] === undefined || field.type === "hidden")
        contextualInput[field.name] = field.value;
    }
    const parsed = hallActions[name].schema.parse(contextualInput);
    const description = describeAction(name);
    if (Boolean(file) !== description.fileRequired)
      throw new Error(description.fileRequired ? "This action requires a file" : "This action does not accept a file");
    let body: BodyInit | undefined;
    const headers = new Headers();
    if (file) {
      const resolved = await resolveUpload(file, this.allowLocalFiles);
      const form = new FormData();
      for (const [key, value] of Object.entries(parsed)) if (value !== undefined) form.set(key, String(value));
      const view = new Uint8Array(
        resolved.bytes.buffer as ArrayBuffer,
        resolved.bytes.byteOffset,
        resolved.bytes.byteLength,
      );
      form.set("file", new Blob([view], { type: resolved.mediaType }), resolved.name);
      body = form;
    } else if (action.method !== "DELETE" && action.method !== "GET") {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(parsed);
    }
    const timeoutMs = name === "mail.send" ? 90000 : file ? 120000 : 30000;
    const response = await this.request(action.href, { method: action.method ?? "POST", headers, body }, timeoutMs);
    return response.status === 204 ? { success: true } : response.json();
  }

  async binary(href: string, offset: number, length: number) {
    const response = await this.request(href);
    if (Number(response.headers.get("content-length")) > maximumTransferBytes)
      throw new Error("Binary exceeds 25 MiB transfer limit");
    if (!response.body) throw new Error("Empty binary response");
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maximumTransferBytes) {
        throw new Error("Binary exceeds 25 MiB transfer limit");
      }
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    return {
      mediaType: response.headers.get("content-type"),
      etag: response.headers.get("etag"),
      totalBytes: size,
      offset,
      nextOffset: Math.min(size, offset + length),
      base64: bytes.subarray(offset, offset + length).toString("base64"),
    };
  }
}
