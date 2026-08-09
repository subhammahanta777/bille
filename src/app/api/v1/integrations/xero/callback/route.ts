/**
 * `GET /api/v1/integrations/xero/callback` — where Xero redirects after
 * consent. Owner session required (the owner's browser is the one that
 * started the flow at `connect/route.ts` and still carries its cookie); the
 * state cookie set there is compared against the `state` query param before
 * anything is exchanged, and cleared either way so it cannot be replayed.
 */

import { cookies } from "next/headers";

import { requireOwner } from "@/lib/auth";
import { isAuthorizationError } from "@/lib/auth/rbac";
import { forbidden } from "@/lib/api/errors";
import { completeXeroOAuth, XeroOAuthError } from "@/lib/integrations/xero/oauth";

import { XERO_OAUTH_STATE_COOKIE } from "../connect/route";

export const dynamic = "force-dynamic";

function html(title: string, body: string): Response {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head>` +
      `<body style="font:15px system-ui;max-width:32rem;margin:4rem auto;line-height:1.5">${body}</body></html>`,
    { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

export async function GET(request: Request): Promise<Response> {
  let user;
  try {
    user = await requireOwner();
  } catch (error) {
    if (isAuthorizationError(error)) return forbidden(error.message);
    throw error;
  }

  const store = await cookies();
  const expectedState = store.get(XERO_OAUTH_STATE_COOKIE)?.value;
  store.set(XERO_OAUTH_STATE_COOKIE, "", { path: "/api/v1/integrations/xero", maxAge: 0 });

  const url = new URL(request.url);
  const errorParam = url.searchParams.get("error");
  if (errorParam) {
    return html("Xero connection declined", `<h1>Connection not completed</h1><p>Xero reported: ${errorParam}</p>`);
  }

  if (!expectedState || expectedState !== url.searchParams.get("state")) {
    return html(
      "Xero connection failed",
      "<h1>Connection not completed</h1><p>The security check did not match. Start the connection again from <code>GET /api/v1/integrations/xero/connect</code>.</p>",
    );
  }

  try {
    await completeXeroOAuth(user.businessId, request.url, expectedState);
  } catch (error) {
    const message = error instanceof XeroOAuthError ? error.message : "The connection could not be completed.";
    return html("Xero connection failed", `<h1>Connection not completed</h1><p>${message}</p>`);
  }

  return html("Xero connected", "<h1>Xero connected</h1><p>You can close this tab.</p>");
}
