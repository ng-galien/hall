import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { ApiUser } from "@hall/api-contract";
import type { Clock } from "../core/clock.js";
import type { SecurityRepository, StoredOAuthClient } from "../repositories/securityRepository.js";
import { hashSessionToken } from "./authService.js";

const AUTHORIZATION_CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PKCE_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;
const ALLOWED_SCOPES = new Set(["mcp"]);

export class OAuthError extends Error {
  constructor(
    readonly oauthCode:
      | "invalid_request"
      | "invalid_client"
      | "invalid_grant"
      | "unauthorized_client"
      | "unsupported_grant_type"
      | "invalid_scope"
      | "access_denied",
    readonly status: number,
    readonly description: string,
  ) {
    super(description);
    this.name = "OAuthError";
  }
}

export function isAllowedOAuthRedirectUri(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password || parsed.hash) return false;
  if (parsed.protocol === "https:") return true;
  if (parsed.protocol === "http:") {
    return ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname);
  }
  return false;
}

export function pkceS256Challenge(verifier: string): string {
  return createHash("sha256").update(verifier, "utf8").digest("base64url");
}

function verifyPkceS256(verifier: string, expectedChallenge: string): boolean {
  if (!PKCE_PATTERN.test(verifier) || !PKCE_PATTERN.test(expectedChallenge)) return false;
  const actual = Buffer.from(pkceS256Challenge(verifier), "utf8");
  const expected = Buffer.from(expectedChallenge, "utf8");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function normalizeScope(rawScope: string | undefined): string {
  if (!rawScope?.trim()) return "mcp";
  const tokens = rawScope.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return "mcp";
  for (const token of tokens) {
    if (!ALLOWED_SCOPES.has(token)) {
      throw new OAuthError("invalid_scope", 400, `Unsupported scope: ${token}`);
    }
  }
  return [...new Set(tokens)].join(" ");
}

function normalizeResource(rawResource: string | undefined, origin: string): string | null {
  if (!rawResource?.trim()) return null;
  const trimmed = rawResource.trim().replace(/\/+$/, "");
  const normalizedOrigin = origin.replace(/\/+$/, "");
  if (trimmed === normalizedOrigin || trimmed === `${normalizedOrigin}/mcp`) return trimmed;
  throw new OAuthError("invalid_request", 400, "Requested resource does not match this Hall instance.");
}

export interface OAuthAuthorizationValidation {
  client: StoredOAuthClient;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  resource: string | null;
  state: string | null;
}

export interface OAuthTokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

export interface OAuthService {
  protectedResourceMetadata(origin: string): Record<string, unknown>;
  authorizationServerMetadata(origin: string): Record<string, unknown>;
  registerClient(input: { clientName: string; redirectUris: string[] }): Promise<{
    client_id: string;
    client_name: string;
    redirect_uris: string[];
    grant_types: string[];
    response_types: string[];
    token_endpoint_auth_method: "none";
  }>;
  validateAuthorizationRequest(
    params: {
      responseType?: string;
      clientId?: string;
      redirectUri?: string;
      codeChallenge?: string;
      codeChallengeMethod?: string;
      scope?: string;
      resource?: string;
      state?: string;
    },
    origin: string,
  ): Promise<OAuthAuthorizationValidation>;
  issueAuthorizationCode(request: OAuthAuthorizationValidation, userId: string): Promise<string>;
  exchangeAuthorizationCode(input: {
    code: string;
    clientId: string;
    redirectUri: string;
    codeVerifier: string;
    resource?: string;
    origin: string;
  }): Promise<OAuthTokenResponse>;
  refreshAccessToken(input: {
    refreshToken: string;
    clientId: string;
    resource?: string;
    origin: string;
  }): Promise<OAuthTokenResponse>;
  revokeToken(token: string): Promise<void>;
  authenticateAccessToken(token: string): Promise<ApiUser | null>;
}

export function createOAuthService({
  securityRepository,
  clock,
}: {
  securityRepository: SecurityRepository;
  clock: Clock;
}): OAuthService {
  return {
    protectedResourceMetadata(origin) {
      const normalized = origin.replace(/\/+$/, "");
      return {
        resource: `${normalized}/mcp`,
        authorization_servers: [normalized],
        bearer_methods_supported: ["header"],
        scopes_supported: ["mcp"],
      };
    },
    authorizationServerMetadata(origin) {
      const normalized = origin.replace(/\/+$/, "");
      return {
        issuer: normalized,
        authorization_endpoint: `${normalized}/oauth/authorize`,
        token_endpoint: `${normalized}/oauth/token`,
        registration_endpoint: `${normalized}/oauth/register`,
        revocation_endpoint: `${normalized}/oauth/revoke`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: ["none"],
        code_challenge_methods_supported: ["S256"],
        scopes_supported: ["mcp"],
      };
    },
    async registerClient(input) {
      const clientName = input.clientName.trim();
      if (!clientName || clientName.length > 200) {
        throw new OAuthError("invalid_request", 400, "client_name must be between 1 and 200 characters.");
      }
      const uniqueUris = [...new Set(input.redirectUris.map((uri) => uri.trim()).filter(Boolean))];
      if (uniqueUris.length === 0 || uniqueUris.length > 10) {
        throw new OAuthError("invalid_request", 400, "redirect_uris must contain between 1 and 10 URIs.");
      }
      for (const uri of uniqueUris) {
        if (!isAllowedOAuthRedirectUri(uri)) {
          throw new OAuthError(
            "invalid_request",
            400,
            "Every redirect_uri must use HTTPS or a loopback HTTP address without fragments or credentials.",
          );
        }
      }
      const stored = await securityRepository.registerOAuthClient(clientName, uniqueUris);
      return {
        client_id: stored.id,
        client_name: stored.clientName,
        redirect_uris: stored.redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      };
    },
    async validateAuthorizationRequest(params, origin) {
      if (!params.clientId) {
        throw new OAuthError("invalid_request", 400, "client_id is required.");
      }
      const client = await securityRepository.findOAuthClient(params.clientId);
      if (!client) {
        throw new OAuthError("invalid_client", 400, "Unknown OAuth client.");
      }
      if (!params.redirectUri || !client.redirectUris.includes(params.redirectUri)) {
        throw new OAuthError("invalid_request", 400, "redirect_uri is missing or not registered for this client.");
      }
      if (params.responseType !== "code") {
        throw new OAuthError("invalid_request", 400, "Only response_type=code is supported.");
      }
      if (params.codeChallengeMethod !== "S256" || !params.codeChallenge || !PKCE_PATTERN.test(params.codeChallenge)) {
        throw new OAuthError("invalid_request", 400, "PKCE S256 code_challenge is required.");
      }
      const scope = normalizeScope(params.scope);
      const resource = normalizeResource(params.resource, origin);
      return {
        client,
        redirectUri: params.redirectUri,
        codeChallenge: params.codeChallenge,
        scope,
        resource,
        state: params.state ?? null,
      };
    },
    async issueAuthorizationCode(request, userId) {
      const code = randomBytes(32).toString("base64url");
      const expiresAt = new Date(clock.now().getTime() + AUTHORIZATION_CODE_TTL_MS).toISOString();
      await securityRepository.createOAuthAuthorizationCode({
        clientId: request.client.id,
        userId,
        redirectUri: request.redirectUri,
        codeChallenge: request.codeChallenge,
        scope: request.scope,
        resource: request.resource,
        codeHash: hashSessionToken(code),
        expiresAt,
      });
      return code;
    },
    async exchangeAuthorizationCode(input) {
      if (!input.code || !input.clientId || !input.redirectUri || !input.codeVerifier) {
        throw new OAuthError("invalid_request", 400, "code, client_id, redirect_uri and code_verifier are required.");
      }
      const now = clock.now();
      const consumed = await securityRepository.consumeOAuthAuthorizationCode({
        codeHash: hashSessionToken(input.code),
        clientId: input.clientId,
        redirectUri: input.redirectUri,
        nowAt: now,
      });
      if (!consumed) {
        throw new OAuthError("invalid_grant", 400, "Authorization code is invalid, expired or already used.");
      }
      if (!verifyPkceS256(input.codeVerifier, consumed.codeChallenge)) {
        throw new OAuthError("invalid_grant", 400, "PKCE code_verifier does not match code_challenge.");
      }
      const requestedResource = normalizeResource(input.resource, input.origin);
      if (consumed.resource && requestedResource && consumed.resource !== requestedResource) {
        throw new OAuthError("invalid_grant", 400, "Requested resource does not match authorization grant.");
      }
      const user = await securityRepository.findUserById(consumed.userId);
      if (user?.status !== "active" || user.passwordChangeRequired) {
        throw new OAuthError("invalid_grant", 400, "Account is inactive or requires a password change.");
      }
      const accessToken = randomBytes(32).toString("base64url");
      const refreshToken = randomBytes(32).toString("base64url");
      const accessExpiresAt = new Date(now.getTime() + ACCESS_TOKEN_TTL_MS).toISOString();
      const refreshExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS).toISOString();
      await securityRepository.createOAuthToken({
        familyId: randomUUID(),
        clientId: input.clientId,
        userId: consumed.userId,
        scope: consumed.scope,
        resource: consumed.resource ?? requestedResource,
        accessTokenHash: hashSessionToken(accessToken),
        refreshTokenHash: hashSessionToken(refreshToken),
        accessExpiresAt,
        refreshExpiresAt,
      });
      return {
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
        refresh_token: refreshToken,
        scope: consumed.scope,
      };
    },
    async refreshAccessToken(input) {
      if (!input.refreshToken || !input.clientId) {
        throw new OAuthError("invalid_request", 400, "refresh_token and client_id are required.");
      }
      if (input.resource) normalizeResource(input.resource, input.origin);
      const now = clock.now();
      const accessToken = randomBytes(32).toString("base64url");
      const refreshToken = randomBytes(32).toString("base64url");
      const accessExpiresAt = new Date(now.getTime() + ACCESS_TOKEN_TTL_MS).toISOString();
      const refreshExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS).toISOString();
      const rotated = await securityRepository.rotateOAuthRefreshToken({
        refreshTokenHash: hashSessionToken(input.refreshToken),
        clientId: input.clientId,
        newAccessTokenHash: hashSessionToken(accessToken),
        newRefreshTokenHash: hashSessionToken(refreshToken),
        accessExpiresAt,
        refreshExpiresAt,
        nowAt: now,
      });
      if (rotated.outcome !== "rotated") {
        throw new OAuthError(
          "invalid_grant",
          400,
          rotated.outcome === "reused"
            ? "Refresh token reuse detected; grant family revoked."
            : "Refresh token is invalid, expired or revoked.",
        );
      }
      return {
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
        refresh_token: refreshToken,
        scope: rotated.token.scope,
      };
    },
    async revokeToken(token) {
      if (!token) return;
      await securityRepository.revokeOAuthToken(hashSessionToken(token), clock.now());
    },
    async authenticateAccessToken(token) {
      const active = await securityRepository.findOAuthAccessToken(hashSessionToken(token), clock.now());
      if (!active) return null;
      const user = await securityRepository.findUserById(active.userId);
      if (user?.status !== "active" || user.passwordChangeRequired) return null;
      const { passwordHash: _passwordHash, ...safeUser } = user;
      return safeUser;
    },
  };
}
