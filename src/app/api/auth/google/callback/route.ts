/**
 * `GET /api/auth/google/callback` — where Google redirects after consent.
 *
 * Unauthenticated by definition, so the handshake cookie planted by
 * `../start/route.ts` is the only thing tying this request to the browser that
 * began the flow. It is cleared before anything is exchanged, whatever happens,
 * so a callback URL cannot be replayed.
 *
 * Every failure below — declined consent, missing or mismatched state, a
 * refused token exchange, a failed id_token assertion, a deactivated account —
 * ends at the same `/login?error=oauth`. See `OAUTH_FAILURE_PATH`.
 */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { env, googleSsoConfigured } from "@/env";
import { record as recordAudit } from "@/lib/audit/log";
import {
  GOOGLE_CALLBACK_MAX_ATTEMPTS,
  GOOGLE_CALLBACK_WINDOW_MS,
  GOOGLE_OAUTH_COOKIE,
  OAUTH_FAILURE_PATH,
  appUrl,
  exchangeGoogleCode,
  googleCookieOptions,
  googleIdentityFromIdToken,
  parseHandshake,
  signInWithGoogle,
  type GoogleSignInResult,
} from "@/lib/auth/google";
import { consumeAttempt, requesterIp } from "@/lib/auth/rate-limit";
import { createSession } from "@/lib/auth/session";
import { recordLogin } from "@/lib/auth/store";

export const dynamic = "force-dynamic";

function failed(): Response {
  return NextResponse.redirect(appUrl(OAUTH_FAILURE_PATH));
}

export async function GET(request: Request): Promise<Response> {
  if (!googleSsoConfigured()) return new Response("Not found", { status: 404 });

  // Per-IP only: nothing here is guessable enough to brute-force, but the
  // callback is an unauthenticated endpoint that does a database write and an
  // outbound HTTPS round trip, and that is worth a budget on its own.
  const limit = consumeAttempt(
    "google_callback",
    await requesterIp(),
    GOOGLE_CALLBACK_MAX_ATTEMPTS,
    GOOGLE_CALLBACK_WINDOW_MS,
  );
  if (!limit.allowed) return failed();

  const store = await cookies();
  const handshake = parseHandshake(store.get(GOOGLE_OAUTH_COOKIE)?.value);
  store.set(GOOGLE_OAUTH_COOKIE, "", { ...googleCookieOptions(), maxAge: 0 });

  const params = new URL(request.url).searchParams;
  const code = params.get("code");

  // A missing cookie covers both "never started here" and "started more than
  // ten minutes ago", which is the expiry check — the browser drops it for us.
  if (!handshake || !code || handshake.state !== params.get("state")) return failed();

  const idToken = await exchangeGoogleCode(code, handshake.verifier);
  if (!idToken) return failed();

  const identity = googleIdentityFromIdToken(idToken, env.GOOGLE_CLIENT_ID ?? "");
  if (!identity) return failed();

  // Caught rather than thrown: a stack trace rendered to somebody who clicked
  // "Sign in with Google" is not a better outcome than the one message, and the
  // console still gets the real cause.
  let result: GoogleSignInResult;
  try {
    result = await signInWithGoogle(identity);
  } catch (error) {
    console.error("Google sign-in could not resolve an account.", error);
    return failed();
  }
  if (!result.ok) return failed();

  await createSession(result.userId);
  await recordLogin(result.userId);

  // The actor is passed explicitly, as in `loginAction`: the session cookie is
  // on a response that has not been sent, so `getCurrentUser()` cannot see it.
  await recordAudit({
    entityType: "users",
    entityId: result.userId,
    userId: result.userId,
    action: result.created ? "created" : "login",
    summary: result.created
      ? `${result.email} created an account with Google.`
      : `${result.email} signed in with Google.`,
  });

  return NextResponse.redirect(appUrl(handshake.next));
}
