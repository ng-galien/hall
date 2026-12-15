import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestMandateContact, createTestServer } from "../src/__tests__/testServer.js";
import { type ServerConfig, validateServerConfig } from "../src/core/config.js";

const issuer = "https://hall-test.cloudflareaccess.com";
const audience = "hall-application";
const administrator = {
  email: "access-admin@example.fr",
  displayName: "Access Admin",
  password: "Access-Admin-Password-2026!",
};
const reader = {
  email: "access-reader@example.fr",
  displayName: "Access Reader",
  password: "Access-Reader-Password-2026!",
};
const access = { cloudflareAccessIssuer: issuer, cloudflareAccessAudience: audience };

let signingKey: CryptoKey;
let foreignKey: CryptoKey;
let publishedKeys: object;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  signingKey = pair.privateKey;
  foreignKey = (await generateKeyPair("RS256")).privateKey;
  publishedKeys = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: "access", alg: "RS256", use: "sig" }] };
});

beforeEach(() => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) =>
    String(input) === `${issuer}/cdn-cgi/access/certs`
      ? Promise.resolve(Response.json(publishedKeys))
      : realFetch(input, init),
  );
});
afterEach(() => vi.unstubAllGlobals());

function assertion(email: string | undefined, claims: Record<string, unknown> = {}, key = signingKey) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ email, sub: "person", iss: issuer, aud: [audience], iat: now, exp: now + 300, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "access" })
    .sign(key);
}

async function setup(config: Partial<ServerConfig>) {
  const server = await createTestServer({ devAutoLogin: false, config });
  await server.agent.post("/api/auth/bootstrap").send(administrator).expect(201);
  const created = await server.agent
    .post("/api/users")
    .send({ ...reader, roles: ["councillor"], contactId: await createTestMandateContact(server.agent) })
    .expect(201);
  const call = (headers: Record<string, string>, name: string, args: object) =>
    server.statelessAgent
      .post("/mcp")
      .set({ Accept: "application/json, text/event-stream", ...headers })
      .send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  const read = (headers: Record<string, string>) => call(headers, "workspace_read", { href: "/api/resources" });
  const create = (headers: Record<string, string>, name: string) =>
    call(headers, "workspace_execute", {
      href: "/api/resources",
      action: "resource.create",
      input: { kind: "text", path: "seed", name, content: "" },
    });
  return { ...server, readerId: created.body.properties.id as string, read, create };
}

// @verifies-requirement HALL-FR-USR-120
describe("MCP identity asserted by Cloudflare Access", () => {
  it("gives each person the rights of their own account, and nothing outside /mcp", async () => {
    const { agent, statelessAgent, readerId, read, create } = await setup(access);
    const asAdministrator = { "Cf-Access-Jwt-Assertion": await assertion(administrator.email.toUpperCase()) };
    const asReader = { "Cf-Access-Jwt-Assertion": await assertion(reader.email) };

    const listed = await read(asReader).expect(200);
    expect(listed.body.result.isError).toBeUndefined();
    expect((await create(asAdministrator, "Allowed").expect(200)).body.result.isError).toBeUndefined();
    expect((await create(asReader, "Forbidden").expect(200)).body.result.isError).toBe(true);

    await statelessAgent.get("/api/resources").set(asAdministrator).expect(401);

    const renewing = { ...reader, email: "access-renewing@example.fr", passwordChangeRequired: true };
    await agent
      .post("/api/users")
      .send({ ...renewing, roles: ["administrator"], contactId: null })
      .expect(201);
    const refused = await read({ "Cf-Access-Jwt-Assertion": await assertion(renewing.email) }).expect(403);
    expect(refused.body.code).toBe("password_change_required");

    await agent.post(`/api/users/${readerId}/disable`).expect(200);
    await read(asReader).expect(403);
  });

  it("refuses an invalid identity even beside a valid Hall session, and an address without account", async () => {
    const { agent, read } = await setup(access);
    const login = await agent
      .post("/api/auth/login")
      .send({ email: administrator.email, password: administrator.password });
    const cookie = String(login.headers["set-cookie"]).split(";", 1)[0] ?? "";
    await read({ Cookie: cookie }).expect(200);

    const now = Math.floor(Date.now() / 1000);
    const refused = [
      "not-a-token",
      await assertion(administrator.email, { exp: now - 60 }),
      await assertion(administrator.email, { aud: ["another-application"] }),
      await assertion(administrator.email, { iss: "https://another.cloudflareaccess.com" }),
      await assertion(administrator.email, {}, foreignKey),
      await assertion(undefined, { common_name: "service-key" }),
    ];
    for (const token of refused) await read({ Cookie: cookie, "Cf-Access-Jwt-Assertion": token }).expect(401);
    await read({ "Cf-Access-Jwt-Assertion": await assertion("unknown@example.fr") }).expect(403);
    await read({}).expect(401);
  });

  it("reports unavailable signing keys as a server failure", async () => {
    const { read } = await setup(access);
    const reachable = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) =>
      String(input) === `${issuer}/cdn-cgi/access/certs`
        ? Promise.resolve(new Response("unavailable", { status: 503 }))
        : reachable(input, init),
    );
    await read({ "Cf-Access-Jwt-Assertion": await assertion(administrator.email) }).expect(500);
  });

  it("ignores the Cloudflare identity when the settings are absent", async () => {
    const { read } = await setup({});
    await read({ "Cf-Access-Jwt-Assertion": await assertion(administrator.email) }).expect(401);
  });

  it("requires both settings and an exact HTTPS issuer", () => {
    const base: ServerConfig = { host: "127.0.0.1", port: 0, database: { kind: "postgres", url: "postgresql://x" } };
    expect(() => validateServerConfig({ ...base, cloudflareAccessIssuer: issuer })).toThrow("configured together");
    expect(() => validateServerConfig({ ...base, ...access, cloudflareAccessIssuer: `${issuer}/` })).toThrow(
      "exact HTTPS",
    );
    expect(() => validateServerConfig({ ...base, ...access })).not.toThrow();
  });
});
