import { randomBytes, timingSafeEqual } from "node:crypto";
import express, { type Request, type Response, Router } from "express";
import type { ServerConfig } from "../../core/config.js";
import type { Cradle } from "../../core/container.js";
import { SESSION_COOKIE_NAME } from "../../services/authService.js";
import { OAuthError } from "../../services/oauthService.js";
import { cookieValue, loadAuthentication, requestContextMiddleware } from "../accessControl.js";

const OAUTH_CSRF_COOKIE = "hall_oauth_csrf";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function canonicalRequestOrigin(request: Request, config: ServerConfig): string {
  if (config.publicOrigin) return config.publicOrigin.replace(/\/+$/, "");
  return `${request.protocol}://${request.get("host")}`;
}

function queryString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

function redirectWithParams(baseUri: string, params: Record<string, string | null | undefined>): string {
  const target = new URL(baseUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") target.searchParams.set(key, value);
  }
  return target.toString();
}

/* Phosphor Eye and EyeSlash, regular weight: the icons of the password field of Hall's login screen. */
const VISIBLE_ICON =
  '<svg class="visible-icon" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M247.31,124.76c-.35-.79-8.82-19.58-27.65-38.41C194.57,61.26,162.88,48,128,48S61.43,61.26,36.34,86.35C17.51,105.18,9,124,8.69,124.76a8,8,0,0,0,0,6.5c.35.79,8.82,19.57,27.65,38.4C61.43,194.74,93.12,208,128,208s66.57-13.26,91.66-38.34c18.83-18.83,27.3-37.61,27.65-38.4A8,8,0,0,0,247.31,124.76ZM128,192c-30.78,0-57.67-11.19-79.93-33.25A133.47,133.47,0,0,1,25,128,133.33,133.33,0,0,1,48.07,97.25C70.33,75.19,97.22,64,128,64s57.67,11.19,79.93,33.25A133.46,133.46,0,0,1,231.05,128C223.84,141.46,192.43,192,128,192Zm0-112a48,48,0,1,0,48,48A48.05,48.05,0,0,0,128,80Zm0,80a32,32,0,1,1,32-32A32,32,0,0,1,128,160Z"/></svg>';
const HIDDEN_ICON =
  '<svg class="hidden-icon" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M53.92,34.62A8,8,0,1,0,42.08,45.38L61.32,66.55C25,88.84,9.38,123.2,8.69,124.76a8,8,0,0,0,0,6.5c.35.79,8.82,19.57,27.65,38.4C61.43,194.74,93.12,208,128,208a127.11,127.11,0,0,0,52.07-10.83l22,24.21a8,8,0,1,0,11.84-10.76Zm47.33,75.84,41.67,45.85a32,32,0,0,1-41.67-45.85ZM128,192c-30.78,0-57.67-11.19-79.93-33.25A133.16,133.16,0,0,1,25,128c4.69-8.79,19.66-33.39,47.35-49.38l18,19.75a48,48,0,0,0,63.66,70l14.73,16.2A112,112,0,0,1,128,192Zm6-95.43a8,8,0,0,1,3-15.72,48.16,48.16,0,0,1,38.77,42.64,8,8,0,0,1-7.22,8.71,6.39,6.39,0,0,1-.75,0,8,8,0,0,1-8-7.26A32.09,32.09,0,0,0,134,96.57Zm113.28,34.69c-.42.94-10.55,23.37-33.36,43.8a8,8,0,1,1-10.67-11.92A132.77,132.77,0,0,0,231.05,128a133.15,133.15,0,0,0-23.12-30.77C185.67,75.19,158.78,64,128,64a118.37,118.37,0,0,0-19.36,1.57A8,8,0,1,1,106,49.79,134,134,0,0,1,128,48c34.88,0,66.57,13.26,91.66,38.35,18.83,18.83,27.3,37.62,27.65,38.41A8,8,0,0,1,247.31,131.26Z"/></svg>';

function renderAuthorizeHtml(input: {
  clientName: string;
  redirectOrigin: string;
  account: { displayName: string; email: string } | null;
  csrf: string;
  errorMessage?: string;
  hidden: Record<string, string>;
}): string {
  const hiddenFields = Object.entries(input.hidden)
    .map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`)
    .join("\n");
  const errorHtml = input.errorMessage ? `<p class="error" role="alert">${escapeHtml(input.errorMessage)}</p>` : "";
  const accountHtml = input.account
    ? `<p class="account">Connecté en tant que <strong>${escapeHtml(input.account.displayName)}</strong> (${escapeHtml(input.account.email)}).</p>`
    : `<div class="field"><label for="email">Adresse électronique</label><input id="email" name="email" type="email" autocomplete="username" required></div>
       <div class="field"><label for="password">Mot de passe</label><div class="password"><input id="password" name="password" type="password" autocomplete="current-password" required><button type="button" class="password-visibility" data-testid="oauth-password-visibility" aria-controls="password" aria-pressed="false" aria-label="Afficher le mot de passe">${VISIBLE_ICON}${HIDDEN_ICON}</button></div></div>
       <script>
         document.querySelector(".password-visibility").addEventListener("click", (event) => {
           const button = event.currentTarget;
           const input = document.getElementById("password");
           const visible = input.type === "password";
           input.type = visible ? "text" : "password";
           button.setAttribute("aria-pressed", String(visible));
           button.setAttribute("aria-label", visible ? "Masquer le mot de passe" : "Afficher le mot de passe");
         });
       </script>`;
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Autoriser l’accès MCP - Hall</title>
  <style>
    :root { color-scheme: light; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #171a1f; background: #f6f7f9; }
    body { margin: 0; padding: 2rem 1rem; display: flex; justify-content: center; }
    main { width: 100%; max-width: 28rem; background: #ffffff; border: 1px solid #d7dce3; border-radius: 10px; padding: 1.5rem; box-shadow: 0 2px 10px rgba(0,0,0,0.04); }
    h1 { font-size: 1.25rem; margin: 0 0 0.75rem 0; }
    p { line-height: 1.5; margin: 0.5rem 0; font-size: 0.95rem; }
    .meta { background: #f4f6f8; border-radius: 6px; padding: 0.75rem; margin: 1rem 0; font-size: 0.9rem; }
    .account { color: #2b3544; }
    .error { background: #fdf2f2; color: #9b1c1c; border: 1px solid #f8b4b4; border-radius: 6px; padding: 0.6rem 0.75rem; }
    .field { display: flex; flex-direction: column; gap: 0.25rem; margin: 0.75rem 0; }
    label { font-size: 0.875rem; font-weight: 600; }
    input[type="email"], #password { font: inherit; padding: 0.55rem 0.65rem; border: 1px solid #bfc7d1; border-radius: 6px; }
    .password { position: relative; display: flex; }
    .password #password { flex: 1; padding-right: 2.75rem; }
    .password-visibility { position: absolute; top: 0; right: 0; bottom: 0; display: flex; align-items: center; justify-content: center; width: 2.5rem; padding: 0; background: transparent; color: #4b5563; }
    .password-visibility svg { width: 1.25rem; height: 1.25rem; }
    .password-visibility .hidden-icon, .password-visibility[aria-pressed="true"] .visible-icon { display: none; }
    .password-visibility[aria-pressed="true"] .hidden-icon { display: block; }
    .actions { display: flex; gap: 0.75rem; margin-top: 1.25rem; }
    button { font: inherit; font-weight: 600; padding: 0.6rem 1rem; border-radius: 6px; cursor: pointer; border: 1px solid transparent; }
    button[value="allow"] { background: #1d4ed8; color: #ffffff; flex: 1; }
    button[value="deny"] { background: #ffffff; color: #374151; border-color: #cbd2da; }
  </style>
</head>
<body>
  <main>
    <h1>Autoriser un assistant MCP</h1>
    <p>L’application <strong>${escapeHtml(input.clientName)}</strong> demande un accès à votre compte Hall via MCP, avec les mêmes droits que votre compte.</p>
    <div class="meta">
      <div><strong>Client :</strong> ${escapeHtml(input.clientName)}</div>
      <div><strong>Redirection :</strong> ${escapeHtml(input.redirectOrigin)}</div>
      <div><strong>Portée :</strong> mcp (renouvellement automatique)</div>
    </div>
    ${errorHtml}
    <form method="post" action="/oauth/authorize">
      <input type="hidden" name="csrf" value="${escapeHtml(input.csrf)}">
      ${hiddenFields}
      ${accountHtml}
      <div class="actions">
        <button type="submit" name="decision" value="allow">Autoriser</button>
        <button type="submit" name="decision" value="deny" formnovalidate>Refuser</button>
      </div>
    </form>
  </main>
</body>
</html>`;
}

function sendOAuthError(response: Response, error: unknown): void {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Pragma", "no-cache");
  if (error instanceof OAuthError) {
    response.status(error.status).json({ error: error.oauthCode, error_description: error.description });
    return;
  }
  response.status(500).json({ error: "server_error", error_description: "Unexpected authorization error." });
}

export function createOAuthRouter({
  authService,
  oauthService,
  config,
  requestContext,
}: Pick<Cradle, "authService" | "oauthService" | "config" | "requestContext">): Router {
  const router = Router();
  const contextAndAuth = [
    requestContextMiddleware(requestContext),
    loadAuthentication(authService, requestContext, config, oauthService),
  ];

  router.get("/.well-known/oauth-protected-resource", (request, response) => {
    response.json(oauthService.protectedResourceMetadata(canonicalRequestOrigin(request, config)));
  });

  router.get("/.well-known/oauth-protected-resource/mcp", (request, response) => {
    response.json(oauthService.protectedResourceMetadata(canonicalRequestOrigin(request, config)));
  });

  router.get("/.well-known/oauth-authorization-server", (request, response) => {
    response.json(oauthService.authorizationServerMetadata(canonicalRequestOrigin(request, config)));
  });

  router.post(
    "/oauth/register",
    requestContextMiddleware(requestContext),
    express.json({ limit: 32 * 1024 }),
    async (request, response) => {
      try {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const clientName = typeof body.client_name === "string" ? body.client_name : "";
        const redirectUris = Array.isArray(body.redirect_uris)
          ? body.redirect_uris.filter((item): item is string => typeof item === "string")
          : [];
        const registered = await oauthService.registerClient({ clientName, redirectUris });
        response.setHeader("Cache-Control", "no-store");
        response.status(201).json(registered);
      } catch (error) {
        sendOAuthError(response, error);
      }
    },
  );

  router.get("/oauth/authorize", ...contextAndAuth, async (request, response) => {
    try {
      const origin = canonicalRequestOrigin(request, config);
      const validated = await oauthService.validateAuthorizationRequest(
        {
          responseType: queryString(request.query.response_type),
          clientId: queryString(request.query.client_id),
          redirectUri: queryString(request.query.redirect_uri),
          codeChallenge: queryString(request.query.code_challenge),
          codeChallengeMethod: queryString(request.query.code_challenge_method),
          scope: queryString(request.query.scope),
          resource: queryString(request.query.resource),
          state: queryString(request.query.state),
        },
        origin,
      );
      const csrf = randomBytes(24).toString("base64url");
      response.cookie(OAUTH_CSRF_COOKIE, csrf, {
        httpOnly: true,
        sameSite: "lax",
        secure: Boolean(config.behindTlsProxy),
        maxAge: 10 * 60 * 1000,
        path: "/oauth/authorize",
      });
      response.setHeader("Cache-Control", "no-store");
      response.type("html").send(
        renderAuthorizeHtml({
          clientName: validated.client.clientName,
          redirectOrigin: new URL(validated.redirectUri).origin,
          account: request.principal
            ? {
                displayName: request.principal.displayName,
                email: (await authService.getUser(request.principal.id).catch(() => null))?.email ?? "",
              }
            : null,
          csrf,
          hidden: {
            response_type: "code",
            client_id: validated.client.id,
            redirect_uri: validated.redirectUri,
            code_challenge: validated.codeChallenge,
            code_challenge_method: "S256",
            scope: validated.scope,
            ...(validated.resource ? { resource: validated.resource } : {}),
            ...(validated.state ? { state: validated.state } : {}),
          },
        }),
      );
    } catch (error) {
      sendOAuthError(response, error);
    }
  });

  router.post(
    "/oauth/authorize",
    ...contextAndAuth,
    express.urlencoded({ extended: false, limit: 32 * 1024 }),
    async (request, response) => {
      try {
        const origin = canonicalRequestOrigin(request, config);
        const body = (request.body ?? {}) as Record<string, unknown>;
        const validated = await oauthService.validateAuthorizationRequest(
          {
            responseType: queryString(body.response_type),
            clientId: queryString(body.client_id),
            redirectUri: queryString(body.redirect_uri),
            codeChallenge: queryString(body.code_challenge),
            codeChallengeMethod: queryString(body.code_challenge_method),
            scope: queryString(body.scope),
            resource: queryString(body.resource),
            state: queryString(body.state),
          },
          origin,
        );
        const cookieCsrf = cookieValue(request, OAUTH_CSRF_COOKIE);
        const formCsrf = queryString(body.csrf);
        if (!cookieCsrf || !formCsrf || !sameSecret(cookieCsrf, formCsrf)) {
          throw new OAuthError("invalid_request", 403, "Invalid or expired authorization form token.");
        }
        const decision = queryString(body.decision);
        if (decision === "deny") {
          response.clearCookie(OAUTH_CSRF_COOKIE, { path: "/oauth/authorize" });
          response.redirect(
            302,
            redirectWithParams(validated.redirectUri, { error: "access_denied", state: validated.state }),
          );
          return;
        }
        let userId = request.principal?.id;
        let passwordChangeRequired = request.principal?.passwordChangeRequired ?? false;
        if (!userId) {
          const email = queryString(body.email)?.trim() ?? "";
          const password = queryString(body.password) ?? "";
          try {
            const loggedIn = await authService.login(email, password);
            userId = loggedIn.session.user.id;
            passwordChangeRequired = loggedIn.session.user.passwordChangeRequired;
            response.cookie(SESSION_COOKIE_NAME, loggedIn.token, {
              httpOnly: true,
              sameSite: "lax",
              secure: Boolean(config.behindTlsProxy),
              maxAge: 12 * 60 * 60 * 1000,
              path: "/",
            });
          } catch {
            response.setHeader("Cache-Control", "no-store");
            response
              .status(401)
              .type("html")
              .send(
                renderAuthorizeHtml({
                  clientName: validated.client.clientName,
                  redirectOrigin: new URL(validated.redirectUri).origin,
                  account: null,
                  csrf: cookieCsrf,
                  errorMessage: "Identifiants invalides. Vérifiez votre adresse et votre mot de passe.",
                  hidden: {
                    response_type: "code",
                    client_id: validated.client.id,
                    redirect_uri: validated.redirectUri,
                    code_challenge: validated.codeChallenge,
                    code_challenge_method: "S256",
                    scope: validated.scope,
                    ...(validated.resource ? { resource: validated.resource } : {}),
                    ...(validated.state ? { state: validated.state } : {}),
                  },
                }),
              );
            return;
          }
        }
        if (passwordChangeRequired) {
          throw new OAuthError("access_denied", 403, "Password replacement is required before granting MCP access.");
        }
        const code = await oauthService.issueAuthorizationCode(validated, userId);
        response.clearCookie(OAUTH_CSRF_COOKIE, { path: "/oauth/authorize" });
        response.redirect(302, redirectWithParams(validated.redirectUri, { code, state: validated.state }));
      } catch (error) {
        sendOAuthError(response, error);
      }
    },
  );

  router.post(
    "/oauth/token",
    requestContextMiddleware(requestContext),
    express.urlencoded({ extended: false, limit: 32 * 1024 }),
    express.json({ limit: 32 * 1024 }),
    async (request, response) => {
      try {
        const origin = canonicalRequestOrigin(request, config);
        const body = (request.body ?? {}) as Record<string, unknown>;
        const grantType = queryString(body.grant_type);
        const tokens =
          grantType === "authorization_code"
            ? await oauthService.exchangeAuthorizationCode({
                code: queryString(body.code) ?? "",
                clientId: queryString(body.client_id) ?? "",
                redirectUri: queryString(body.redirect_uri) ?? "",
                codeVerifier: queryString(body.code_verifier) ?? "",
                resource: queryString(body.resource),
                origin,
              })
            : grantType === "refresh_token"
              ? await oauthService.refreshAccessToken({
                  refreshToken: queryString(body.refresh_token) ?? "",
                  clientId: queryString(body.client_id) ?? "",
                  resource: queryString(body.resource),
                  origin,
                })
              : (() => {
                  throw new OAuthError(
                    "unsupported_grant_type",
                    400,
                    "Supported grant types: authorization_code, refresh_token.",
                  );
                })();
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Pragma", "no-cache");
        response.status(200).json(tokens);
      } catch (error) {
        sendOAuthError(response, error);
      }
    },
  );

  router.post(
    "/oauth/revoke",
    requestContextMiddleware(requestContext),
    express.urlencoded({ extended: false, limit: 32 * 1024 }),
    express.json({ limit: 32 * 1024 }),
    async (request, response) => {
      try {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const token = queryString(body.token) ?? "";
        await oauthService.revokeToken(token);
        response.setHeader("Cache-Control", "no-store");
        response.status(200).json({ revoked: true });
      } catch (error) {
        sendOAuthError(response, error);
      }
    },
  );

  return router;
}
