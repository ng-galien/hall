import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createTestMandateContact, createTestServer } from "../src/__tests__/testServer.js";
import { pkceS256Challenge } from "../src/services/oauthService.js";

const administrator = {
  email: "oauth-admin@example.fr",
  displayName: "OAuth Admin",
  password: "OAuth-Admin-Password-2026!",
};
const reader = {
  email: "oauth-reader@example.fr",
  displayName: "OAuth Reader",
  password: "OAuth-Reader-Password-2026!",
};

function extractCsrf(html: string): string {
  const match = /name="csrf"\s+value="([^"]+)"/.exec(html);
  if (!match?.[1]) throw new Error("Missing CSRF token in authorize HTML");
  return match[1];
}

function cookiePair(setCookie: string[] | undefined, name: string): string {
  const found = (setCookie ?? []).find((entry) => entry.startsWith(`${name}=`));
  if (!found) throw new Error(`Missing cookie ${name}`);
  return found.split(";", 1)[0]!;
}

describe("MCP OAuth 2.1 + PKCE authorization", () => {
  it("supports discovery, dynamic registration, PKCE flow, Bearer MCP calls, refresh rotation, reuse detection and revocation", async () => {
    const clock = { current: new Date("2026-12-07T18:00:00.000Z"), now: () => new Date(clock.current) };
    const advanceMinutes = (minutes: number) => {
      clock.current = new Date(clock.current.getTime() + minutes * 60_000);
    };
    const { agent, statelessAgent } = await createTestServer({
      devAutoLogin: false,
      clock,
      config: { publicOrigin: "https://hall.example.fr" },
    });

    await agent.post("/api/auth/bootstrap").send(administrator).expect(201);
    await agent
      .post("/api/users")
      .send({
        ...reader,
        roles: ["councillor"],
        contactId: await createTestMandateContact(agent),
      })
      .expect(201);

    // 1. Unauthenticated /mcp advertises OAuth protected-resource metadata
    const unauth = await statelessAgent.post("/mcp").send({}).expect(401);
    expect(unauth.headers["www-authenticate"]).toBe(
      'Bearer resource_metadata="https://hall.example.fr/.well-known/oauth-protected-resource"',
    );

    // 2. Metadata endpoints
    const protectedMeta = await statelessAgent.get("/.well-known/oauth-protected-resource").expect(200);
    expect(protectedMeta.body).toMatchObject({
      resource: "https://hall.example.fr/mcp",
      authorization_servers: ["https://hall.example.fr"],
      bearer_methods_supported: ["header"],
    });
    const mcpProtectedMeta = await statelessAgent.get("/.well-known/oauth-protected-resource/mcp").expect(200);
    expect(mcpProtectedMeta.body).toEqual(protectedMeta.body);

    const serverMeta = await statelessAgent.get("/.well-known/oauth-authorization-server").expect(200);
    expect(serverMeta.body).toMatchObject({
      issuer: "https://hall.example.fr",
      authorization_endpoint: "https://hall.example.fr/oauth/authorize",
      token_endpoint: "https://hall.example.fr/oauth/token",
      registration_endpoint: "https://hall.example.fr/oauth/register",
      revocation_endpoint: "https://hall.example.fr/oauth/revoke",
      code_challenge_methods_supported: ["S256"],
    });

    // 3. Dynamic Client Registration rejects unsafe redirect URIs and registers valid loopback client
    await statelessAgent
      .post("/oauth/register")
      .send({ client_name: "Unsafe", redirect_uris: ["http://attacker.example/cb"] })
      .expect(400);
    const redirectUri = "http://127.0.0.1:43123/callback";
    const registration = await statelessAgent
      .post("/oauth/register")
      .send({ client_name: "Claude Code Test", redirect_uris: [redirectUri] })
      .expect(201);
    const clientId = registration.body.client_id as string;
    expect(clientId).toBeTruthy();

    // 4. Authorize + PKCE flow (including deny path)
    const verifier = randomBytes(48).toString("base64url");
    const challenge = pkceS256Challenge(verifier);
    const authQuery = {
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: challenge,
      code_challenge_method: "S256",
      scope: "mcp",
      resource: "https://hall.example.fr/mcp",
      state: "opaque-state-1",
    };
    const authorizeGet = await statelessAgent.get("/oauth/authorize").query(authQuery).expect(200);
    expect(authorizeGet.text).toContain("Claude Code Test");
    const csrf = extractCsrf(authorizeGet.text);
    const csrfCookie = cookiePair(authorizeGet.headers["set-cookie"] as unknown as string[], "hall_oauth_csrf");

    const denied = await statelessAgent
      .post("/oauth/authorize")
      .set("Cookie", csrfCookie)
      .type("form")
      .send({ ...authQuery, csrf, decision: "deny" })
      .expect(302);
    expect(denied.headers.location).toContain("error=access_denied");
    expect(denied.headers.location).toContain("state=opaque-state-1");

    const approveGet = await statelessAgent.get("/oauth/authorize").query(authQuery).expect(200);
    const approveCsrf = extractCsrf(approveGet.text);
    const approveCsrfCookie = cookiePair(approveGet.headers["set-cookie"] as unknown as string[], "hall_oauth_csrf");
    const approved = await statelessAgent
      .post("/oauth/authorize")
      .set("Cookie", approveCsrfCookie)
      .type("form")
      .send({ ...authQuery, csrf: approveCsrf, decision: "allow", email: reader.email, password: reader.password })
      .expect(302);
    const callbackUrl = new URL(approved.headers.location as string);
    expect(callbackUrl.searchParams.get("state")).toBe("opaque-state-1");
    const code = callbackUrl.searchParams.get("code")!;
    expect(code).toBeTruthy();

    // 5. Token exchange enforces PKCE and single-use code
    await statelessAgent
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: randomBytes(48).toString("base64url"),
      })
      .expect(400);

    // Code was consumed by the failed attempt; re-issue a fresh code for the happy path
    const approve2Get = await statelessAgent.get("/oauth/authorize").query(authQuery).expect(200);
    const approve2Csrf = extractCsrf(approve2Get.text);
    const approve2CsrfCookie = cookiePair(approve2Get.headers["set-cookie"] as unknown as string[], "hall_oauth_csrf");
    const approved2 = await statelessAgent
      .post("/oauth/authorize")
      .set("Cookie", approve2CsrfCookie)
      .type("form")
      .send({ ...authQuery, csrf: approve2Csrf, decision: "allow", email: reader.email, password: reader.password })
      .expect(302);
    const freshCode = new URL(approved2.headers.location as string).searchParams.get("code")!;

    const tokenRes = await statelessAgent
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "authorization_code",
        code: freshCode,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      })
      .expect(200);
    expect(tokenRes.headers["cache-control"]).toBe("no-store");
    const accessToken1 = tokenRes.body.access_token as string;
    const refreshToken1 = tokenRes.body.refresh_token as string;
    expect(tokenRes.body.token_type).toBe("Bearer");
    expect(tokenRes.body.expires_in).toBe(3600);

    // Replay of authorization code fails
    await statelessAgent
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "authorization_code",
        code: freshCode,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      })
      .expect(400);

    // 6. Bearer token authenticates /mcp and enforces the councillor's read-only RBAC
    const mcpCall = (token: string, name: string, args: object) =>
      statelessAgent
        .post("/mcp")
        .set("Authorization", `Bearer ${token}`)
        .set("Accept", "application/json, text/event-stream")
        .send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

    const readOk = await mcpCall(accessToken1, "workspace_read", { href: "/api/resources" }).expect(200);
    expect(readOk.body.result.isError).toBeUndefined();
    const writeDenied = await mcpCall(accessToken1, "workspace_execute", {
      href: "/api/resources",
      action: "resource.create",
      input: { kind: "text", path: "seed", name: "Forbidden", content: "" },
    }).expect(200);
    expect(writeDenied.body.result.isError).toBe(true);

    // 7. After 2 hours (past 1h access expiry), old access token fails 401 and refresh token rotates cleanly
    advanceMinutes(120);
    await mcpCall(accessToken1, "workspace_read", { href: "/api/resources" }).expect(401);

    const refreshed = await statelessAgent
      .post("/oauth/token")
      .type("form")
      .send({ grant_type: "refresh_token", refresh_token: refreshToken1, client_id: clientId })
      .expect(200);
    const accessToken2 = refreshed.body.access_token as string;
    const refreshToken2 = refreshed.body.refresh_token as string;
    expect(accessToken2).not.toBe(accessToken1);
    expect(refreshToken2).not.toBe(refreshToken1);

    const readAfterRefresh = await mcpCall(accessToken2, "workspace_read", { href: "/api/resources" }).expect(200);
    expect(readAfterRefresh.body.result.isError).toBeUndefined();

    // 8. Reusing the already-rotated refresh token revokes the entire token family immediately
    await statelessAgent
      .post("/oauth/token")
      .type("form")
      .send({ grant_type: "refresh_token", refresh_token: refreshToken1, client_id: clientId })
      .expect(400);
    await mcpCall(accessToken2, "workspace_read", { href: "/api/resources" }).expect(401);
    await statelessAgent
      .post("/oauth/token")
      .type("form")
      .send({ grant_type: "refresh_token", refresh_token: refreshToken2, client_id: clientId })
      .expect(400);

    // 9. Explicit revocation and account disabling revoke active tokens
    const approve3Get = await statelessAgent.get("/oauth/authorize").query(authQuery).expect(200);
    const approve3Csrf = extractCsrf(approve3Get.text);
    const approve3CsrfCookie = cookiePair(approve3Get.headers["set-cookie"] as unknown as string[], "hall_oauth_csrf");
    const approved3 = await statelessAgent
      .post("/oauth/authorize")
      .set("Cookie", approve3CsrfCookie)
      .type("form")
      .send({ ...authQuery, csrf: approve3Csrf, decision: "allow", email: reader.email, password: reader.password })
      .expect(302);
    const code3 = new URL(approved3.headers.location as string).searchParams.get("code")!;
    const token3 = await statelessAgent
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "authorization_code",
        code: code3,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      })
      .expect(200);
    await mcpCall(token3.body.access_token, "workspace_read", { href: "/api/resources" }).expect(200);
    await statelessAgent.post("/oauth/revoke").send({ token: token3.body.refresh_token }).expect(200);
    await mcpCall(token3.body.access_token, "workspace_read", { href: "/api/resources" }).expect(401);
  });
});
