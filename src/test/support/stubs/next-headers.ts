/**
 * Stub for `next/headers`.
 *
 * `cookies()` and `headers()` are per-request in real Next.js, backed by
 * AsyncLocalStorage. There is no request here — the integration suite calls
 * Server Actions directly as functions — so this stands in a single mutable
 * jar for the whole worker process instead. That is safe because the config
 * this stub is loaded under (`vitest.integration.config.mts`) forces
 * `fileParallelism: false` and `maxWorkers: 1`: exactly one test runs at a
 * time, so "global" and "per-request" coincide.
 *
 * Tests do not poke this module directly. `../auth.ts`'s `signInAs` /
 * `signOut` are the intended interface — they own the session row alongside
 * the cookie so the two never drift apart.
 */

const cookieJar = new Map<string, string>();
const headerJar = new Map<string, string>();

/** For `../auth.ts` only. */
export function __setCookie(name: string, value: string): void {
  cookieJar.set(name, value);
}

export function __clearCookies(): void {
  cookieJar.clear();
}

export function __setHeader(name: string, value: string): void {
  headerJar.set(name.toLowerCase(), value);
}

export function __clearHeaders(): void {
  headerJar.clear();
}

interface StubCookie {
  name: string;
  value: string;
}

interface StubCookieStore {
  get(name: string): StubCookie | undefined;
  set(name: string, value: string, options?: unknown): void;
  delete(name: string): void;
  has(name: string): boolean;
}

export async function cookies(): Promise<StubCookieStore> {
  return {
    get(name: string) {
      const value = cookieJar.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set(name: string, value: string) {
      // Matches real Next.js: `.set(name, "", { maxAge: 0 })` is how
      // `destroySession` clears the cookie, so an empty value deletes it.
      if (value === "") cookieJar.delete(name);
      else cookieJar.set(name, value);
    },
    delete(name: string) {
      cookieJar.delete(name);
    },
    has(name: string) {
      return cookieJar.has(name);
    },
  };
}

interface StubHeaders {
  get(name: string): string | null;
}

export async function headers(): Promise<StubHeaders> {
  return {
    get(name: string) {
      return headerJar.get(name.toLowerCase()) ?? null;
    },
  };
}
