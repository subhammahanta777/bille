/**
 * `GET /api/auth/google/start?next=<path>` — no session required; this is how
 * one is obtained. Stashes the CSRF state, the PKCE verifier and the validated
 * destination in a short-lived httpOnly cookie, then 302s to Google's consent
 * screen. `../callback/route.ts` reads that cookie back.
 *
 * 404 when Google SSO is not configured, so an unset `GOOGLE_CLIENT_ID` is a
 * feature that does not exist rather than one that half-works.
 */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { googleSsoConfigured } from "@/env";
import {
  GOOGLE_OAUTH_COOKIE,
  HANDSHAKE_TTL_SECONDS,
  googleCookieOptions,
  startGoogleOAuth,
} from "@/lib/auth/google";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  // A plain 404 rather than `@/lib/api/errors` — that envelope is documented as
  // the `/api/v1/**` contract, and this route answers a browser, not a client.
  if (!googleSsoConfigured()) return new Response("Not found", { status: 404 });

  const { handshake, authorizeUrl } = startGoogleOAuth(
    new URL(request.url).searchParams.get("next"),
  );

  const store = await cookies();
  store.set(GOOGLE_OAUTH_COOKIE, JSON.stringify(handshake), {
    ...googleCookieOptions(),
    maxAge: HANDSHAKE_TTL_SECONDS,
  });

  return NextResponse.redirect(authorizeUrl);
}
