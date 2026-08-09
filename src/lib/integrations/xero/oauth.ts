import "server-only";

/**
 * The OAuth 2.0 authorisation-code handshake with Xero.
 *
 * The redirect URI is always `${APP_URL}/api/v1/integrations/xero/callback` —
 * computed, not stored — so it can never drift from the route that actually
 * handles it. The owner registers that exact URL in their Xero app's settings
 * when they create the Client ID / Client Secret entered via
 * `POST /api/v1/integrations/xero/credentials`.
 */

import { randomBytes } from "node:crypto";

import { XeroClient } from "xero-node";

import { env } from "@/env";

import { readXeroCredentials } from "./credential-store";
import { XERO_SCOPES } from "./client";
import { writeXeroTokenSet } from "./token-store";

export const XERO_OAUTH_STATE_COOKIE = "bille_xero_oauth_state";

export function xeroRedirectUri(): string {
  return `${env.APP_URL.replace(/\/$/, "")}/api/v1/integrations/xero/callback`;
}

function buildClient(clientId: string, clientSecret: string, state: string): XeroClient {
  return new XeroClient({
    clientId,
    clientSecret,
    redirectUris: [xeroRedirectUri()],
    scopes: [...XERO_SCOPES],
    state,
  });
}

export class XeroOAuthError extends Error {}

/** A fresh CSRF nonce for the consent round trip. The caller stashes it in a short-lived cookie. */
export function generateOAuthState(): string {
  return randomBytes(24).toString("base64url");
}

/** The URL to send the owner's browser to for Xero's consent screen. */
export async function buildXeroAuthorizeUrl(businessId: string, state: string): Promise<string> {
  const credentials = await readXeroCredentials(businessId);
  if (!credentials) {
    throw new XeroOAuthError("Xero is not configured yet — save a Client ID and Client Secret first.");
  }

  const client = buildClient(credentials.clientId, credentials.clientSecret, state);
  await client.initialize();
  const url = await client.buildConsentUrl();
  if (!url) throw new XeroOAuthError("Xero did not return a consent URL.");
  return url;
}

/**
 * Exchanges the callback for a token set, resolves the connected tenant, and
 * persists both. `callbackUrl` is the full URL the browser landed on
 * (including the `code`/`state` query string).
 */
export async function completeXeroOAuth(
  businessId: string,
  callbackUrl: string,
  expectedState: string,
): Promise<void> {
  const credentials = await readXeroCredentials(businessId);
  if (!credentials) {
    throw new XeroOAuthError("Xero is not configured — save a Client ID and Client Secret first.");
  }

  const client = buildClient(credentials.clientId, credentials.clientSecret, expectedState);
  await client.initialize();

  const tokenSet = await client.apiCallback(callbackUrl);
  const tenants = await client.updateTenants(false);
  const tenant = tenants[0];
  if (!tenant) {
    throw new XeroOAuthError(
      "Xero did not report a connected organisation. Approve the connection for at least one org.",
    );
  }

  await writeXeroTokenSet(businessId, {
    accessToken: tokenSet.access_token!,
    refreshToken: tokenSet.refresh_token!,
    expiresAt: tokenSet.expires_at ?? Math.floor(Date.now() / 1000) + 1800,
    idToken: tokenSet.id_token ?? null,
    tenantId: tenant.tenantId,
    tenantName: tenant.tenantName ?? tenant.tenantId,
    connectedAt: new Date().toISOString(),
  });
}
