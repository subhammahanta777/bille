import "server-only";

/**
 * The OAuth 2.0 authorisation-code handshake with Google, hand-rolled the same
 * way `@/lib/integrations/xero/oauth` hand-rolls Xero's: a state cookie, a
 * redirect URI computed from `APP_URL` rather than stored, and a start/callback
 * route pair either side of it. Google's own SDK would be a dependency for
 * roughly forty lines of `fetch` and `node:crypto`.
 *
 * The redirect URI is always `${APP_URL}/api/auth/google/callback` — computed,
 * so it can never drift from the route that handles it. The owner registers
 * that exact URL against the Web application OAuth client whose ID and secret
 * become `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
 *
 * Every claim assertion below is a pure function taking the client id and the
 * clock explicitly, so the security rules are testable without a network or a
 * database — which is the whole reason they live here rather than inline in the
 * callback route.
 */

import { createHash, randomBytes } from "node:crypto";

import { db } from "@/db/client";
import { env } from "@/env";
import { createOwnerRecord } from "@/lib/accounts/create-owner";
import {
  isUniqueViolation,
  markEmailVerified,
  prepareAccountTokenStore,
} from "@/lib/accounts/store";

import { safeRedirectTarget } from "./login-schema";
import { findUserByEmail } from "./store";

const AUTHORIZE_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

/** `openid` for the id_token itself; `email profile` for the two claims we read off it. */
const SCOPES = "openid email profile";

/**
 * One cookie carries all three pieces of the handshake — CSRF state, PKCE
 * verifier, and the validated post-sign-in destination. It is httpOnly and
 * scoped to this route prefix, and the callback deletes it before doing
 * anything, so none of the three can be read, tampered with, or replayed.
 */
export const GOOGLE_OAUTH_COOKIE = "bille_google_oauth";
const COOKIE_PATH = "/api/auth/google";

/** Long enough for a consent screen and an account chooser, short enough to be worthless if leaked. */
export const HANDSHAKE_TTL_SECONDS = 600;

/** Per-IP budget for the callback. Generous — a real person retries; a script sprays. */
export const GOOGLE_CALLBACK_MAX_ATTEMPTS = 12;
export const GOOGLE_CALLBACK_WINDOW_MS = 15 * 60 * 1000;

export function googleRedirectUri(): string {
  return `${env.APP_URL.replace(/\/$/, "")}/api/auth/google/callback`;
}

/** Cookie options for the handshake cookie, matching the Xero module's. */
export function googleCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.NODE_ENV === "production",
    path: COOKIE_PATH,
  };
}

export interface GoogleHandshake {
  state: string;
  /** PKCE code verifier — the plaintext whose S256 hash went to Google. */
  verifier: string;
  /** Already passed through `safeRedirectTarget`, so it is a same-site path. */
  next: string;
}

function base64url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

/**
 * Mints the handshake and the URL to send the browser to.
 *
 * `next` is validated here rather than in the callback: the value that survives
 * is the only one ever written to the cookie, so the callback has nothing left
 * to trust. `safeRedirectTarget` is the same guard `?next=` on the password
 * login already uses — an absolute URL, a protocol-relative `//evil.example` or
 * anything that is not a path all collapse to `/dashboard`.
 */
export function startGoogleOAuth(next: string | undefined | null): {
  handshake: GoogleHandshake;
  authorizeUrl: string;
} {
  const verifier = base64url(randomBytes(32));
  const handshake: GoogleHandshake = {
    state: base64url(randomBytes(24)),
    verifier,
    next: safeRedirectTarget(next),
  };

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: SCOPES,
    state: handshake.state,
    code_challenge: base64url(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
  });

  return { handshake, authorizeUrl: `${AUTHORIZE_ENDPOINT}?${params}` };
}

/** Reads the cookie back. Returns null for anything that is not the shape we wrote. */
export function parseHandshake(cookieValue: string | undefined | null): GoogleHandshake | null {
  if (!cookieValue) return null;
  try {
    const parsed: unknown = JSON.parse(cookieValue);
    const { state, verifier, next } = (parsed ?? {}) as Record<string, unknown>;
    if (typeof state !== "string" || typeof verifier !== "string") return null;
    if (state === "" || verifier === "") return null;
    // Re-validated on the way out as well: the cookie is ours, but a path that
    // reaches `redirect()` is not the place to rely on that.
    return { state, verifier, next: safeRedirectTarget(typeof next === "string" ? next : null) };
  } catch {
    return null;
  }
}

export interface GoogleIdentity {
  /** Lowercased, as the `lower(email)` unique index expects. */
  email: string;
  name: string;
}

/**
 * The claims we assert on, and nothing else.
 *
 * `email_verified` must be a real boolean `true`: some providers stringify it,
 * and coercing `"false"` to truthy on a security assertion is exactly the kind
 * of leniency that lets an unverified Google address take over an account.
 */
interface IdTokenPayload {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
}

/**
 * Decodes an `id_token` and asserts every claim that makes it trustworthy,
 * returning the identity it carries or `null`.
 *
 * **The signature is deliberately not checked.** That is defensible here and
 * only here: this token did not arrive from the browser, it came straight from
 * Google's token endpoint over TLS in a direct, server-to-server code exchange
 * that also proved possession of the client secret and the PKCE verifier — so
 * the transport already establishes who sent it, which is all a signature check
 * would add. Fetching Google's JWKS and verifying RS256 would be a second
 * network round trip and a key cache to answer a question TLS has answered.
 *
 * Skipping the *audience* would not be defensible, and is not skipped: without
 * `aud === GOOGLE_CLIENT_ID`, an id_token minted for any other Google OAuth
 * client — including one the attacker registered — would sign its bearer in
 * here as whoever it names.
 */
export function googleIdentityFromIdToken(
  idToken: string,
  clientId: string,
  now: number = Date.now(),
): GoogleIdentity | null {
  const segments = idToken.split(".");
  if (segments.length !== 3) return null;

  let payload: IdTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(segments[1] as string, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object") return null;

  // Google mints both spellings and has never committed to one.
  if (payload.iss !== "accounts.google.com" && payload.iss !== "https://accounts.google.com") {
    return null;
  }
  // The `clientId === ""` half matters: an unconfigured deployment must not let
  // a token carrying `aud: ""` match by accident.
  if (clientId === "" || payload.aud !== clientId) return null;
  if (typeof payload.exp !== "number" || payload.exp * 1000 <= now) return null;
  if (payload.email_verified !== true) return null;
  if (typeof payload.email !== "string" || !payload.email.includes("@")) return null;

  const email = payload.email.trim().toLowerCase();
  // Google omits `name` when the profile scope yields nothing useful; the
  // column is not-null, and the local part is a better placeholder than "".
  const name = (typeof payload.name === "string" ? payload.name.trim() : "") || email.split("@")[0]!;

  return { email, name };
}

/**
 * Exchanges the authorisation code for the token response and returns its raw
 * `id_token`. Returns null for any non-200 or malformed body — the caller turns
 * every failure into the same message, so the distinction buys nothing.
 */
export async function exchangeGoogleCode(code: string, verifier: string): Promise<string | null> {
  try {
    const response = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID ?? "",
        client_secret: env.GOOGLE_CLIENT_SECRET ?? "",
        redirect_uri: googleRedirectUri(),
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const idToken = (body as { id_token?: unknown } | null)?.id_token;
    return typeof idToken === "string" && idToken !== "" ? idToken : null;
  } catch {
    return null;
  }
}

export type GoogleSignInResult =
  | { ok: true; userId: string; email: string; created: boolean }
  | { ok: false };

/**
 * Turns a verified Google identity into the user to sign in, creating the
 * account on first arrival.
 *
 * A deactivated account is refused rather than reactivated — Google proving the
 * address does not undo an owner's decision to switch someone off.
 */
export async function signInWithGoogle(identity: GoogleIdentity): Promise<GoogleSignInResult> {
  const existing = await findUserByEmail(identity.email);

  if (existing) {
    if (!existing.isActive) return { ok: false };
    // Google's assertion is the same proof a confirmation link provides, and
    // `(app)/layout.tsx` will not open the application without it — a password
    // signup that never clicked its link would otherwise sign in here and land
    // straight back on `/verify-email`. Idempotent, so the usual case is a read.
    await markEmailVerified(existing.id, existing.email);
    return { ok: true, userId: existing.id, email: existing.email, created: false };
  }

  // Runs the one-time legacy-user backfill *before* this user exists, so a
  // first-ever signup on a fresh deployment cannot be grandfathered by it.
  await prepareAccountTokenStore();

  try {
    const created = await db.transaction((tx) =>
      createOwnerRecord(
        { name: identity.name, email: identity.email, hashedPassword: null, emailVerified: true },
        tx,
      ),
    );
    return { ok: true, userId: created.id, email: created.email, created: true };
  } catch (error) {
    // Two callbacks for the same brand-new address at once: the loser of the
    // race signs in as the row the winner just made.
    if (isUniqueViolation(error)) {
      const raced = await findUserByEmail(identity.email);
      if (raced?.isActive) {
        return { ok: true, userId: raced.id, email: raced.email, created: false };
      }
      return { ok: false };
    }
    throw error;
  }
}

/**
 * `NextResponse.redirect` needs an absolute URL, and `request.url` is the
 * internal origin behind a proxy — `APP_URL` is the one the browser knows.
 */
export function appUrl(path: string): URL {
  return new URL(path, `${env.APP_URL.replace(/\/$/, "")}/`);
}

/**
 * Where every failed handshake lands. Bad state, expired state, a refused
 * exchange, a failed claim assertion and a deactivated account are one
 * indistinguishable message: told apart, they are an account-enumeration
 * oracle, and not one of them is something the person can act on anyway.
 */
export const OAUTH_FAILURE_PATH = "/login?error=oauth";
