import { randomBytes } from "node:crypto";
import type { ApiUser } from "@hall/api-contract";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import type { ServerConfig } from "../core/config.js";
import { logger } from "../core/logger.js";
import type { SecurityRepository } from "../repositories/securityRepository.js";
import { hashSessionToken } from "./authService.js";

export const CLOUDFLARE_ACCESS_HEADER = "cf-access-jwt-assertion";

/** Unavailable or malformed signing keys: a server failure, not a refusal of the person. */
const SIGNING_KEY_FAILURES = new Set(["ERR_JOSE_GENERIC", "ERR_JWKS_TIMEOUT", "ERR_JWKS_INVALID"]);

export type AssertedAccount = { kind: "account"; user: ApiUser } | { kind: "invalid" } | { kind: "unknown_account" };

export interface CloudflareAccessService {
  readonly configured: boolean;
  /** The active Hall account named by a signed Cloudflare Access assertion. */
  authenticateAssertion(assertion: string): Promise<AssertedAccount>;
  /** A token the internal API calls of one MCP request present, kept in memory until that request ends. */
  issueRequestToken(userId: string): { token: string; revoke: () => void };
  authenticateRequestToken(token: string): Promise<ApiUser | null>;
}

// @implements-requirement HALL-FR-USR-120
export function createCloudflareAccessService({
  config,
  securityRepository,
}: {
  config: ServerConfig;
  securityRepository: SecurityRepository;
}): CloudflareAccessService {
  const issuer = config.cloudflareAccessIssuer;
  const audience = config.cloudflareAccessAudience;
  const keys = issuer ? createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer)) : null;
  const requestTokens = new Map<string, string>();

  async function assertedEmail(assertion: string): Promise<string | null> {
    if (!keys || !issuer || !audience) return null;
    try {
      const { payload } = await jwtVerify(assertion, keys, {
        issuer,
        audience,
        algorithms: ["RS256"],
        requiredClaims: ["exp", "iat", "sub"],
      });
      return typeof payload.email === "string" && payload.email ? payload.email : null;
    } catch (error) {
      if (!(error instanceof errors.JOSEError) || SIGNING_KEY_FAILURES.has(error.code)) throw error;
      logger.warn({ code: error.code }, "Cloudflare Access assertion refused");
      return null;
    }
  }

  return {
    configured: keys !== null,
    async authenticateAssertion(assertion) {
      const email = await assertedEmail(assertion);
      if (!email) return { kind: "invalid" };
      const user = await securityRepository.findUserByEmail(email);
      if (user?.status !== "active") return { kind: "unknown_account" };
      const { passwordHash: _passwordHash, ...safeUser } = user;
      return { kind: "account", user: safeUser };
    },
    issueRequestToken(userId) {
      const token = randomBytes(32).toString("base64url");
      const key = hashSessionToken(token);
      requestTokens.set(key, userId);
      return { token, revoke: () => void requestTokens.delete(key) };
    },
    async authenticateRequestToken(token) {
      const userId = requestTokens.get(hashSessionToken(token));
      if (!userId) return null;
      const user = await securityRepository.findUserById(userId);
      if (user?.status !== "active" || user.passwordChangeRequired) return null;
      const { passwordHash: _passwordHash, ...safeUser } = user;
      return safeUser;
    },
  };
}
