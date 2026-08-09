/**
 * Stub for `next/cache`.
 *
 * Every export the app uses (`refresh`, and the couple of call sites that
 * still reach for `revalidateTag`/`updateTag`) exists purely to invalidate the
 * Next.js router cache after a mutation. There is no router cache outside a
 * running Next.js server, so every one of these is a no-op here — the
 * integration suite asserts against the database directly, never against a
 * cached render.
 */
export function refresh(): void {}

export function updateTag(_tag: string): void {}

export function revalidateTag(_tag: string, _cacheLife?: unknown): void {}

export function revalidatePath(_path: string): void {}
