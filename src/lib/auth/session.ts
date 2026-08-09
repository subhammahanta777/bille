import "server-only";

/**
 * The cookie-bound half of the session system.
 *
 * `cookies()` is **async** in Next.js 16 and may only be *written* from a
 * Server Action or a Route Handler, so `createSession` and `destroySession` are
 * only callable from those. `getSession` is read-only and safe anywhere on the
 * server; it is wrapped in React's `cache()` so a page that checks
 * authorisation in a layout, again in the page, and a third time inside a query
 * helper still performs exactly one database round trip per request.
 */

import { cache } from "react";
import { cookies, headers } from "next/headers";

import { env } from "@/env";

import {
  deleteSession,
  deleteSessionByToken,
  insertSession,
  lookupSessionByToken,
} from "./store";
import { SESSION_COOKIE_NAME, SESSION_TTL_MS, generateSessionToken } from "./tokens";
import type { AuthContext, AuthSession, AuthUser, SessionOrigin } from "./types";

export { SESSION_COOKIE_NAME };

/**
 * `secure` is off in development because the dev server is plain HTTP and a
 * secure cookie would simply never be stored. §6 of the spec requires encrypted
 * transport in production, where this flips on.
 */
function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.NODE_ENV === "production",
    path: "/",
  };
}

/** Best-effort request origin, recorded so the owner's device list is useful. */
async function requestOrigin(): Promise<SessionOrigin> {
  try {
    const h = await headers();
    const forwarded = h.get("x-forwarded-for");
    return {
      ipAddress: forwarded?.split(",")[0]?.trim() || h.get("x-real-ip") || null,
      userAgent: h.get("user-agent"),
    };
  } catch {
    return {};
  }
}

/**
 * Issue a session for `userId` and plant the cookie.
 *
 * Server Actions / Route Handlers only — writing a cookie during a render is a
 * runtime error in Next.js.
 */
export async function createSession(
  userId: string,
  origin?: SessionOrigin,
): Promise<AuthSession> {
  const token = generateSessionToken();
  const resolved = origin ?? (await requestOrigin());
  const session = await insertSession(userId, token, resolved);

  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, {
    ...cookieOptions(),
    // Kept in step with the row's TTL; the row is still the authority.
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });

  return session;
}

/** The raw cookie value, or undefined. */
export async function getSessionToken(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value;
}

/**
 * The current session and user, or `null`.
 *
 * De-duplicated per request by `cache()`. Never throws: a missing, malformed,
 * expired or revoked cookie all resolve to `null`, which is what every caller
 * wants to branch on.
 */
export const getSession = cache(async (): Promise<AuthContext | null> => {
  const token = await getSessionToken();
  if (!token) return null;
  return lookupSessionByToken(token);
});

/** Convenience: just the user. Same single round trip. */
export async function getCurrentUser(): Promise<AuthUser | null> {
  return (await getSession())?.user ?? null;
}

/**
 * The signed-in caller's tenant, or `null` if nobody is signed in.
 *
 * This is THE function every other feature area scopes its queries by —
 * `WHERE business_id = await currentBusinessId()` (or the Drizzle equivalent)
 * belongs on every read and write of a multi-tenant table. Backed by the same
 * per-request `cache()` as `getSession`, so calling it once per query helper
 * costs nothing extra.
 *
 * Returns `null` rather than throwing so it composes with `getCurrentUser()`;
 * callers on an already-authenticated path (after `requireUser()` /
 * `requirePermission()`) can rely on it being non-null, or just read
 * `user.businessId` off the user they already have in hand.
 */
export async function currentBusinessId(): Promise<string | null> {
  return (await getCurrentUser())?.businessId ?? null;
}

/**
 * Revoke the caller's session and clear the cookie.
 *
 * Deletes the row first: if the cookie write somehow fails, the credential is
 * already dead server-side, which is the safe order.
 */
export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;

  if (token) {
    await deleteSessionByToken(token);
  }

  store.set(SESSION_COOKIE_NAME, "", { ...cookieOptions(), maxAge: 0 });
}

/**
 * Revoke a specific session id (from the owner's device list). If it happens to
 * be the caller's own, the cookie is cleared too so the UI does not keep
 * pretending they are signed in.
 */
export async function destroySessionById(sessionId: string): Promise<void> {
  const current = await getSession();
  await deleteSession(sessionId);

  if (current?.session.id === sessionId) {
    const store = await cookies();
    store.set(SESSION_COOKIE_NAME, "", { ...cookieOptions(), maxAge: 0 });
  }
}
