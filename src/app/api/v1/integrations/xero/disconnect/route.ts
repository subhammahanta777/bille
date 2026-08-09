/**
 * `POST /api/v1/integrations/xero/disconnect` — owner session. Revokes the
 * token at Xero on a best-effort basis (network failure there must not block
 * clearing the local connection — a stuck "connected" state that can never be
 * cleared is worse than one revoke call silently failing) and always clears
 * the local token set, which is what actually stops any further sync.
 */

import { XeroClient } from "xero-node";

import { requireOwner } from "@/lib/auth";
import { isAuthorizationError } from "@/lib/auth/rbac";
import { forbidden } from "@/lib/api/errors";
import { readXeroCredentials } from "@/lib/integrations/xero/credential-store";
import { clearXeroTokenSet, readXeroTokenSet } from "@/lib/integrations/xero/token-store";

export const dynamic = "force-dynamic";

export async function POST(): Promise<Response> {
  let user;
  try {
    user = await requireOwner();
  } catch (error) {
    if (isAuthorizationError(error)) return forbidden(error.message);
    throw error;
  }

  const [credentials, tokenSet] = await Promise.all([
    readXeroCredentials(user.businessId),
    readXeroTokenSet(user.businessId),
  ]);

  if (credentials && tokenSet) {
    try {
      const client = new XeroClient({
        clientId: credentials.clientId,
        clientSecret: credentials.clientSecret,
      });
      await client.initialize();
      client.setTokenSet({ refresh_token: tokenSet.refreshToken });
      await client.revokeToken();
    } catch (error) {
      console.error("Xero token revocation failed; clearing the local connection anyway.", error);
    }
  }

  await clearXeroTokenSet(user.businessId);

  return new Response(null, { status: 204 });
}
