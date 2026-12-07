import { createHash, randomBytes, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, rename, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { type CloudflareAccessCredentials, cloudflareAccessFromEnv, WorkspaceClient } from "./client.js";

const cookieSessionSchema = z.object({
  origin: z.url(),
  token: z.string().min(1),
  expiresAt: z.iso.datetime(),
});
const oauthSessionSchema = z.object({
  origin: z.url(),
  authMode: z.literal("oauth"),
  clientId: z.string().min(1),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.iso.datetime(),
});
const storedSessionSchema = z.union([oauthSessionSchema, cookieSessionSchema]);
export type StoredSession = z.infer<typeof storedSessionSchema>;
export type StoredOAuthSession = z.infer<typeof oauthSessionSchema>;
const identitySchema = z.object({ properties: z.object({ displayName: z.string(), roles: z.array(z.string()) }) });
const oauthTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1),
});
const oauthRegistrationResponseSchema = z.object({
  client_id: z.string().min(1),
});

export function isOAuthSession(session: StoredSession): session is StoredOAuthSession {
  return "authMode" in session && session.authMode === "oauth";
}

export function hallOrigin(value: string) {
  new WorkspaceClient(value);
  return new URL(value).origin;
}

export function sessionDirectory() {
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "hall", "mcp");
}

function location(origin: string) {
  const directory = sessionDirectory();
  return { directory, file: join(directory, `${createHash("sha256").update(origin).digest("hex")}.json`) };
}

export async function checkPrivate(path: string, directory = false) {
  const entry = await lstat(path);
  if (process.platform === "win32")
    throw new Error("Private MCP session storage is not implemented on Windows. No session was stored.");
  if (
    entry.isSymbolicLink() ||
    (directory ? !entry.isDirectory() : !entry.isFile()) ||
    (entry.mode & 0o077) !== 0 ||
    entry.uid !== process.getuid?.()
  )
    throw new Error("Hall MCP session storage must be owned by this user and private (directory 700, file 600).");
}

// @implements-requirement HALL-FR-WSP-470
export async function loadSession(origin: string): Promise<StoredSession | undefined> {
  const { directory, file } = location(origin);
  const content = await readPrivateJson(directory, file);
  if (content === undefined) return undefined;
  const value = storedSessionSchema.parse(content);
  if (value.origin !== origin) throw new Error("Hall MCP session origin mismatch.");
  return value;
}

/** Reads a JSON file of the private session directory; undefined when it does not exist. */
export async function readPrivateJson(directory: string, file: string): Promise<unknown> {
  try {
    await checkPrivate(directory, true);
    await checkPrivate(file);
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      return JSON.parse(await handle.readFile("utf8"));
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Atomically writes a file readable by this user only (file 600 in a directory 700). */
export async function writePrivateJson(directory: string, file: string, value: unknown) {
  if (process.platform === "win32")
    throw new Error("Private MCP session storage is not implemented on Windows. No session was stored.");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await checkPrivate(directory, true);
  await chmod(directory, 0o700);
  const temporary = `${file}.${randomUUID()}.tmp`;
  const handle = await open(temporary, "wx", 0o600);
  try {
    await handle.writeFile(`${JSON.stringify(value)}\n`);
  } finally {
    await handle.close();
  }
  try {
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function saveSession(value: StoredSession) {
  const { directory, file } = location(value.origin);
  await writePrivateJson(directory, file, storedSessionSchema.parse(value));
}

function cloudflareHeaders(credentials?: CloudflareAccessCredentials): Record<string, string> {
  return credentials
    ? {
        "CF-Access-Client-Id": credentials.clientId,
        "CF-Access-Client-Secret": credentials.clientSecret,
      }
    : {};
}

async function auth(
  origin: string,
  path: "login" | "session" | "logout",
  credential?: { kind: "cookie" | "bearer"; value: string },
  body?: unknown,
  cloudflare = cloudflareAccessFromEnv(),
) {
  const response = await fetch(`${origin}/api/auth/${path}`, {
    method: path === "session" ? "GET" : "POST",
    headers: {
      "content-type": "application/json",
      Origin: origin,
      ...cloudflareHeaders(cloudflare),
      ...(credential
        ? credential.kind === "bearer"
          ? { Authorization: `Bearer ${credential.value}` }
          : { Cookie: `hall_session=${encodeURIComponent(credential.value)}` }
        : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok)
    throw new Error(
      `Hall authentication HTTP ${response.status}. Check the instance/account or run hall-workspace-mcp login again. No session secret is displayed.`,
    );
  return response;
}

async function oauthRequest(
  origin: string,
  path: "/oauth/register" | "/oauth/token" | "/oauth/revoke",
  body: Record<string, unknown>,
  cloudflare = cloudflareAccessFromEnv(),
) {
  const response = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Origin: origin,
      ...cloudflareHeaders(cloudflare),
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    throw new Error(
      `Hall OAuth HTTP ${response.status} on ${path}. Run hall-workspace-mcp login --oauth --url ${origin} again. No secret is displayed.`,
    );
  }
  return response;
}

export async function refreshOAuthSession(origin: string, cloudflare = cloudflareAccessFromEnv()): Promise<string> {
  const current = await loadSession(origin);
  if (!current || !isOAuthSession(current)) {
    throw new Error(`No saved Hall OAuth session for ${origin}. Run hall-workspace-mcp login --oauth --url ${origin}.`);
  }
  const response = await oauthRequest(
    origin,
    "/oauth/token",
    {
      grant_type: "refresh_token",
      refresh_token: current.refreshToken,
      client_id: current.clientId,
    },
    cloudflare,
  );
  const tokens = oauthTokenResponseSchema.parse(await response.json());
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
  await saveSession({
    origin,
    authMode: "oauth",
    clientId: current.clientId,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt,
  });
  return tokens.access_token;
}

export async function loginOAuthSession(
  origin: string,
  options: {
    onAuthorizeUrl?: (url: string) => void;
    timeoutMs?: number;
    cloudflare?: CloudflareAccessCredentials;
  } = {},
) {
  if (process.platform === "win32")
    throw new Error("Private MCP session storage is not implemented on Windows. No session was stored.");
  const cloudflare = options.cloudflare ?? cloudflareAccessFromEnv();
  const state = randomBytes(24).toString("base64url");
  const codeVerifier = randomBytes(48).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier, "utf8").digest("base64url");
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("Unable to bind local OAuth callback port.");
  }
  const redirectUri = `http://127.0.0.1:${address.port}/callback`;
  try {
    const registrationResponse = await oauthRequest(
      origin,
      "/oauth/register",
      { client_name: "Hall Workspace MCP (stdio)", redirect_uris: [redirectUri] },
      cloudflare,
    );
    const { client_id: clientId } = oauthRegistrationResponseSchema.parse(await registrationResponse.json());
    const authorizeUrl = new URL(`${origin}/oauth/authorize`);
    authorizeUrl.searchParams.set("response_type", "code");
    authorizeUrl.searchParams.set("client_id", clientId);
    authorizeUrl.searchParams.set("redirect_uri", redirectUri);
    authorizeUrl.searchParams.set("code_challenge", codeChallenge);
    authorizeUrl.searchParams.set("code_challenge_method", "S256");
    authorizeUrl.searchParams.set("scope", "mcp");
    authorizeUrl.searchParams.set("resource", `${origin}/mcp`);
    authorizeUrl.searchParams.set("state", state);

    const codePromise = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Hall OAuth authorization timed out.")),
        options.timeoutMs ?? 180_000,
      );
      server.on("request", (request, response) => {
        const incoming = new URL(request.url ?? "/", redirectUri);
        if (incoming.pathname !== "/callback") {
          response.writeHead(404).end();
          return;
        }
        clearTimeout(timer);
        const error = incoming.searchParams.get("error");
        const returnedState = incoming.searchParams.get("state");
        const code = incoming.searchParams.get("code");
        if (error || returnedState !== state || !code) {
          response
            .writeHead(400, { "content-type": "text/html; charset=utf-8" })
            .end(
              "<!doctype html><meta charset=utf-8><p>Autorisation Hall MCP annulée ou invalide. Vous pouvez fermer cet onglet.</p>",
            );
          reject(
            new Error(error ? `Hall OAuth authorization denied: ${error}` : "Invalid OAuth callback state or code."),
          );
          return;
        }
        response
          .writeHead(200, { "content-type": "text/html; charset=utf-8" })
          .end(
            "<!doctype html><meta charset=utf-8><p>Connexion Hall MCP autorisée. Vous pouvez fermer cet onglet.</p>",
          );
        resolve(code);
      });
    });

    if (options.onAuthorizeUrl) options.onAuthorizeUrl(authorizeUrl.toString());
    else console.error(`Open this URL in your browser to authorize Hall MCP:\n${authorizeUrl.toString()}`);

    const code = await codePromise;
    const tokenResponse = await oauthRequest(
      origin,
      "/oauth/token",
      {
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
        resource: `${origin}/mcp`,
      },
      cloudflare,
    );
    const tokens = oauthTokenResponseSchema.parse(await tokenResponse.json());
    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
    await saveSession({
      origin,
      authMode: "oauth",
      clientId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt,
    });
    return sessionStatus(origin);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

// @implements-requirement HALL-FR-WSP-470
export async function loginSession(origin: string, email: string, password: string) {
  if (process.platform === "win32")
    throw new Error("Private MCP session storage is not implemented on Windows. No session was stored.");
  const cloudflare = cloudflareAccessFromEnv();
  const response = await auth(origin, "login", undefined, { email, password }, cloudflare);
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith("hall_session="));
  if (!cookie) throw new Error("Hall login did not return a session cookie.");
  const token = decodeURIComponent(cookie.split(";", 1)[0].slice("hall_session=".length));
  const maxAge = /;\s*Max-Age=(\d+)/i.exec(cookie)?.[1];
  if (!maxAge) throw new Error("Hall login did not return a session lifetime.");
  const expiresAt = new Date(Date.now() + Number(maxAge) * 1000).toISOString();
  try {
    await saveSession({ origin, token, expiresAt });
  } catch (error) {
    await auth(origin, "logout", { kind: "cookie", value: token }, {}, cloudflare).catch(() => undefined);
    throw error;
  }
  return sessionStatus(origin);
}

export async function sessionStatus(origin: string) {
  const cloudflare = cloudflareAccessFromEnv();
  const session = await loadSession(origin);
  if (!session)
    throw new Error("No saved Hall MCP session for this origin. Run hall-workspace-mcp login --url <origin>.");
  if (isOAuthSession(session)) {
    let token = session.accessToken;
    if (Date.parse(session.expiresAt) <= Date.now() + 60_000) {
      token = await refreshOAuthSession(origin, cloudflare);
    }
    let response: Response;
    try {
      response = await auth(origin, "session", { kind: "bearer", value: token }, undefined, cloudflare);
    } catch {
      token = await refreshOAuthSession(origin, cloudflare);
      response = await auth(origin, "session", { kind: "bearer", value: token }, undefined, cloudflare);
    }
    const updated = await loadSession(origin);
    const identity = identitySchema.parse(await response.json()).properties;
    return {
      origin,
      authMode: "oauth" as const,
      ...identity,
      expiresAt: updated?.expiresAt ?? session.expiresAt,
    };
  }
  const response = await auth(origin, "session", { kind: "cookie", value: session.token }, undefined, cloudflare);
  const identity = identitySchema.parse(await response.json()).properties;
  return { origin, ...identity, expiresAt: session.expiresAt };
}

// @implements-requirement HALL-FR-WSP-470
export async function logoutSession(origin: string) {
  const cloudflare = cloudflareAccessFromEnv();
  let revoked = false;
  let warning: string | undefined;
  try {
    const session = await loadSession(origin);
    if (session) {
      if (isOAuthSession(session)) {
        await oauthRequest(origin, "/oauth/revoke", { token: session.refreshToken }, cloudflare);
      } else {
        await auth(origin, "logout", { kind: "cookie", value: session.token }, {}, cloudflare);
      }
      revoked = true;
    }
  } catch {
    warning =
      "Server revocation could not be confirmed; the server session may remain valid until expiry. Check connectivity and revoke account access in Hall if required.";
  }
  try {
    await rm(location(origin).file, { force: true });
  } catch {
    throw new Error("Unable to remove the local Hall MCP session. Check private storage permissions.");
  }
  return { origin, localSessionRemoved: true, serverSessionRevoked: revoked, ...(warning ? { warning } : {}) };
}
