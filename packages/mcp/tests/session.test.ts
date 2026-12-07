import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { cloudflareAccessFromEnv, WorkspaceClient } from "../src/client.js";
import {
  hallOrigin,
  loadSession,
  loginSession,
  logoutSession,
  refreshOAuthSession,
  sessionDirectory,
  sessionStatus,
  writePrivateJson,
} from "../src/session.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
// @verifies-requirement HALL-FR-WSP-470
it("stores only a private per-origin session and erases it even when revocation cannot be confirmed", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "hall-session-test-"));
  vi.stubEnv("XDG_CONFIG_HOME", temporary);
  const password = "test-password-never-stored";
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url) =>
      String(url).endsWith("/login")
        ? new Response("{}", { headers: { "set-cookie": "hall_session=test-token; Max-Age=43200; HttpOnly" } })
        : new Response(JSON.stringify({ properties: { displayName: "Test", roles: ["contributor"] } })),
    );
  try {
    expect(await loginSession("https://hall.example", "test@example.test", password)).toMatchObject({
      displayName: "Test",
    });
    const directory = join(temporary, "hall/mcp");
    const files = await readdir(directory);
    expect(files).toHaveLength(1);
    const file = join(directory, files[0]);
    expect((await stat(directory)).mode & 0o777).toBe(0o700);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await readFile(file, "utf8")).not.toContain(password);
    expect(await loadSession("https://other.example")).toBeUndefined();
    fetch.mockRejectedValue(new Error("offline"));
    expect(await logoutSession("https://hall.example")).toMatchObject({
      localSessionRemoved: true,
      serverSessionRevoked: false,
    });
    expect(await readdir(directory)).toEqual([]);
    expect(() => hallOrigin("http://external.example")).toThrow("HTTPS");
    expect(() => hallOrigin("https://hall.example/api")).toThrow("origin");
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

it("attaches Cloudflare Access service token headers and refreshes OAuth Bearer tokens automatically on 401", async () => {
  expect(cloudflareAccessFromEnv({})).toBeUndefined();
  expect(() => cloudflareAccessFromEnv({ HALL_CF_ACCESS_CLIENT_ID: "only-id" })).toThrow("together");
  const cf = cloudflareAccessFromEnv({
    HALL_CF_ACCESS_CLIENT_ID: "cf-id.access",
    HALL_CF_ACCESS_CLIENT_SECRET: "cf-secret",
  });
  expect(cf).toEqual({ clientId: "cf-id.access", clientSecret: "cf-secret" });

  const seenAuth: string[] = [];
  const seenCfIds: string[] = [];
  let calls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const headers = new Headers(init?.headers);
    seenAuth.push(headers.get("authorization") ?? "");
    seenCfIds.push(headers.get("cf-access-client-id") ?? "");
    calls += 1;
    if (calls === 1) return new Response("expired", { status: 401 });
    return new Response(JSON.stringify({ properties: { ok: true } }), {
      headers: { "content-type": "application/json" },
    });
  });

  const client = new WorkspaceClient("https://hall.example", undefined, {
    accessToken: "expired-token",
    refreshAccessToken: async () => "fresh-token",
    cloudflareAccess: cf,
  });
  expect(await client.read("/api/resources")).toEqual({ properties: { ok: true } });
  expect(seenAuth).toEqual(["Bearer expired-token", "Bearer fresh-token"]);
  expect(seenCfIds).toEqual(["cf-id.access", "cf-id.access"]);
});

it("refreshes, reports status and revokes a stored OAuth session via /oauth/token and /oauth/revoke", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "hall-oauth-session-test-"));
  vi.stubEnv("XDG_CONFIG_HOME", temporary);
  vi.stubEnv("HALL_CF_ACCESS_CLIENT_ID", "cf-id.access");
  vi.stubEnv("HALL_CF_ACCESS_CLIENT_SECRET", "cf-secret");
  const origin = "https://hall.example";
  const file = join(sessionDirectory(), `${createHash("sha256").update(origin).digest("hex")}.json`);
  try {
    await writePrivateJson(sessionDirectory(), file, {
      origin,
      authMode: "oauth",
      clientId: "client-1",
      accessToken: "old-access",
      refreshToken: "old-refresh",
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("cf-access-client-id")).toBe("cf-id.access");
      expect(headers.get("cf-access-client-secret")).toBe("cf-secret");
      const href = String(url);
      calls.push(href);
      if (href.endsWith("/oauth/token")) {
        return new Response(
          JSON.stringify({
            access_token: "rotated-access",
            token_type: "Bearer",
            expires_in: 3600,
            refresh_token: "rotated-refresh",
          }),
          { headers: { "content-type": "application/json" } },
        );
      }
      if (href.endsWith("/api/auth/session")) {
        expect(headers.get("authorization")).toBe("Bearer rotated-access");
        return new Response(JSON.stringify({ properties: { displayName: "Maire", roles: ["administrator"] } }), {
          headers: { "content-type": "application/json" },
        });
      }
      if (href.endsWith("/oauth/revoke")) {
        return new Response(JSON.stringify({ revoked: true }), { headers: { "content-type": "application/json" } });
      }
      throw new Error(`Unexpected URL ${href}`);
    });

    expect(await refreshOAuthSession(origin)).toBe("rotated-access");
    const saved = await loadSession(origin);
    expect(saved).toMatchObject({ authMode: "oauth", accessToken: "rotated-access", refreshToken: "rotated-refresh" });
    expect(await sessionStatus(origin)).toMatchObject({ authMode: "oauth", displayName: "Maire" });
    expect(await logoutSession(origin)).toMatchObject({ localSessionRemoved: true, serverSessionRevoked: true });
    expect(calls).toContain(`${origin}/oauth/token`);
    expect(calls).toContain(`${origin}/oauth/revoke`);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
