/**
 * Stub for `next/navigation`.
 *
 * `redirect()` in real Next.js throws a special value the framework's own
 * error boundary unwinds; outside a request there is no boundary to catch it,
 * so this throws a plain, greppable error instead. `rbac.ts`'s `requireUser`
 * calls this when nobody is signed in — every test that exercises a guarded
 * action must sign a user in first (see `../auth.ts`), or it will see this
 * thrown and fail loudly rather than silently pass with a null user.
 */
export class NextRedirectStub extends Error {
  readonly url: string;
  constructor(url: string) {
    super(`NEXT_REDIRECT to ${url} (stubbed — the integration suite has no router to follow it)`);
    this.name = "NextRedirectStub";
    this.url = url;
  }
}

export function redirect(url: string): never {
  throw new NextRedirectStub(url);
}

export function permanentRedirect(url: string): never {
  throw new NextRedirectStub(url);
}

export function notFound(): never {
  throw new Error("NEXT_NOT_FOUND (stubbed)");
}
