/**
 * Signs a fixture user in for the duration of one test.
 *
 * The suite calls Server Actions and query helpers directly as plain
 * functions — there is no HTTP layer to carry a `Set-Cookie` header — so
 * "signed in" means: a real row in `sessions` (via the real `insertSession`,
 * the same helper the login action uses) plus the matching token planted in
 * the `next/headers` stub's cookie jar. Everything downstream —
 * `getSession`, `requirePermission`, `requireOwner` — reads through the real
 * `./session.ts` and cannot tell the difference from a browser request.
 */

import { insertSession } from "@/lib/auth/store";
import { SESSION_COOKIE_NAME, generateSessionToken } from "@/lib/auth/tokens";

import { __clearCookies, __setCookie } from "./stubs/next-headers";

/** Plants a live session for `userId` and returns the raw token, if needed. */
export async function signInAs(userId: string): Promise<string> {
  const token = generateSessionToken();
  await insertSession(userId, token, { ipAddress: "127.0.0.1", userAgent: "vitest" });
  __setCookie(SESSION_COOKIE_NAME, token);
  return token;
}

/** Clears the cookie jar so the next `getSession()` sees nobody signed in. */
export function signOut(): void {
  __clearCookies();
}
