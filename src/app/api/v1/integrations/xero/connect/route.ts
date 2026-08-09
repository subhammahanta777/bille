/**
 * `GET /api/v1/integrations/xero/connect` — owner session. Starts the OAuth
 * handshake: stashes a CSRF nonce in a short-lived cookie, then 302s to Xero's
 * consent screen. `callback/route.ts` reads the cookie back to verify it.
 */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { env } from "@/env";
import { requireOwner } from "@/lib/auth";
import { isAuthorizationError } from "@/lib/auth/rbac";
import { forbidden, badRequest } from "@/lib/api/errors";
import { buildXeroAuthorizeUrl, generateOAuthState, XeroOAuthError } from "@/lib/integrations/xero/oauth";

export const dynamic = "force-dynamic";

export const XERO_OAUTH_STATE_COOKIE = "bille_xero_oauth_state";

export async function GET(): Promise<Response> {
  let user;
  try {
    user = await requireOwner();
  } catch (error) {
    if (isAuthorizationError(error)) return forbidden(error.message);
    throw error;
  }

  const state = generateOAuthState();

  let url: string;
  try {
    url = await buildXeroAuthorizeUrl(user.businessId, state);
  } catch (error) {
    if (error instanceof XeroOAuthError) return badRequest(error.message);
    throw error;
  }

  const store = await cookies();
  store.set(XERO_OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/api/v1/integrations/xero",
    maxAge: 600,
  });

  return NextResponse.redirect(url);
}
