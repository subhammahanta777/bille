import "server-only";

/**
 * Turns stored credentials + a stored token set into a ready-to-call
 * `XeroClient`, refreshing the access token first when it is stale.
 *
 * `getXeroClient()` returns `null` rather than throwing whenever Xero is not
 * configured or not connected — every caller (the status endpoint, the sync
 * job) is expected to treat that as "show a clear unconfigured state", per the
 * task brief, not as an error to surface.
 */

import { XeroClient } from "xero-node";

import { readXeroCredentials } from "./credential-store";
import { readXeroTokenSet, writeXeroTokenSet, type XeroTokenSet } from "./token-store";

/** Space-separated in the actual request; kept as an array here for readability. */
export const XERO_SCOPES = [
  "openid",
  "profile",
  "email",
  "accounting.transactions",
  "accounting.contacts",
  "accounting.settings",
  "offline_access",
] as const;

/** Refresh this many seconds before the stored expiry, so a slow request never races it. */
const REFRESH_SKEW_SECONDS = 60;

export type XeroConnectionState =
  | { configured: false }
  | { configured: true; connected: false }
  | { configured: true; connected: true; tenantId: string; tenantName: string };

export async function getXeroConnectionState(businessId: string): Promise<XeroConnectionState> {
  const credentials = await readXeroCredentials(businessId);
  if (!credentials) return { configured: false };

  const tokenSet = await readXeroTokenSet(businessId);
  if (!tokenSet) return { configured: true, connected: false };

  return {
    configured: true,
    connected: true,
    tenantId: tokenSet.tenantId,
    tenantName: tokenSet.tenantName,
  };
}

export interface XeroConnection {
  client: XeroClient;
  tenantId: string;
}

/** `null` when Xero has no stored credentials or has never completed the OAuth handshake. */
export async function getXeroClient(businessId: string): Promise<XeroConnection | null> {
  const credentials = await readXeroCredentials(businessId);
  if (!credentials) return null;

  let tokenSet = await readXeroTokenSet(businessId);
  if (!tokenSet) return null;

  const client = new XeroClient();

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (tokenSet.expiresAt - REFRESH_SKEW_SECONDS <= nowSeconds) {
    tokenSet = await refresh(businessId, client, credentials.clientId, credentials.clientSecret, tokenSet);
  } else {
    client.setTokenSet({
      access_token: tokenSet.accessToken,
      refresh_token: tokenSet.refreshToken,
      id_token: tokenSet.idToken ?? undefined,
      expires_at: tokenSet.expiresAt,
    });
  }

  return { client, tenantId: tokenSet.tenantId };
}

async function refresh(
  businessId: string,
  client: XeroClient,
  clientId: string,
  clientSecret: string,
  previous: XeroTokenSet,
): Promise<XeroTokenSet> {
  const refreshed = await client.refreshWithRefreshToken(clientId, clientSecret, previous.refreshToken);

  const next: XeroTokenSet = {
    ...previous,
    accessToken: refreshed.access_token!,
    refreshToken: refreshed.refresh_token ?? previous.refreshToken,
    expiresAt: refreshed.expires_at ?? Math.floor(Date.now() / 1000) + 1800,
    idToken: refreshed.id_token ?? previous.idToken,
  };

  await writeXeroTokenSet(businessId, next);
  return next;
}
