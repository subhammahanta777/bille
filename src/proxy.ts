/**
 * Request proxy — Next.js 16's replacement for `middleware.ts`.
 *
 * Lives at `src/proxy.ts` (not the repository root) because Next resolves the
 * file as a sibling of the `app` directory, and this project's app directory is
 * `src/app`. It exports a function named `proxy` and runs on the Node.js
 * runtime; the edge runtime is not supported for this file in Next 16.
 *
 * Two redirects, and only two:
 *
 *   • an unauthenticated request for anything in the `(app)` route group goes
 *     to `/login`, carrying `?next=` so the user lands where they were headed;
 *   • an authenticated request for `/login` or `/` goes to `/dashboard`.
 *
 * A signed-out request for `/` is *not* redirected — `src/app/page.tsx` is a
 * real public landing page now (product pitch + the guest invoice builder), so
 * `/` behaves exactly like `/login`: reachable while signed out, bounced away
 * once a session is confirmed. It is listed in `PUBLIC_PATHS` for that
 * reason, not treated as a separate case. `/?demo=1` is the single exemption —
 * see the comment on the check itself.
 *
 * The `/login`→`/dashboard` redirect lives here rather than only in the page
 * itself so it is a real 307 rather than a client-side
 * `<meta http-equiv="refresh">`. `src/app/page.tsx` (the landing page) does its
 * own `getSession()` check as a backstop for a deployment that bypasses the
 * proxy, same as `/login` does.
 *
 * The session cookie is resolved against the `sessions` table rather than
 * merely being *present*, for one specific reason: an optimistic
 * cookie-presence check would send a stale-but-well-formed cookie from `/login`
 * to `/dashboard`, where the page's own `requireUser()` would send it back to
 * `/login` — a redirect loop. Validating here, and clearing the dead cookie on
 * the way past, makes both directions agree.
 *
 * This is *not* the authorisation boundary. The proxy only ever answers "is
 * anybody signed in"; roles and permissions are enforced in the data access
 * layer (`src/lib/auth/rbac.ts`), which is where a request that skips the proxy
 * entirely still meets a guard.
 */

import { NextResponse, type NextRequest } from "next/server";

import {
  SESSION_COOKIE_NAME,
  SESSION_TOUCH_INTERVAL_MS,
  looksLikeSessionToken,
} from "@/lib/auth/tokens";

export const config = {
  /**
   * Everything except:
   *  - `/_next/*` — build output, image optimisation and the dev HMR channel.
   *    Without this exclusion the redirect below would intercept CSS, JS and
   *    the hot-reload socket.
   *  - `/api/*` — the integration API (§5) authenticates with its own
   *    credentials; answering a machine client with a 302 to an HTML login page
   *    is never the right response.
   *  - anything with a file extension, i.e. static assets under `public/`.
   */
  matcher: ["/((?!_next|api|favicon\\.ico|.*\\.[\\w]+$).*)"],
};

/** Paths that must stay reachable while signed out. */
const PUBLIC_PATHS = ["/login", "/"];

/**
 * Routes that carry their own authorization logic and must never be touched
 * here, in either direction — owned by the account-lifecycle build.
 *
 *  - `/setup` has to work with **no session at all** (there is nobody to be
 *    signed in as before the first owner exists), which `PUBLIC_PATHS`
 *    cannot express: that list *redirects a signed-in visitor away*, and
 *    `/setup` must stay reachable for its later steps precisely because the
 *    owner *is* signed in by then. `resolveSetupGate` in
 *    `@/lib/accounts/setup.ts` is the real gate; `createOwnerAction` in
 *    `@/lib/accounts/setup-actions.ts` is what actually enforces the
 *    once-only lock.
 *  - `/invite`, `/reset` and `/verify` are emailed links: a possibly
 *    signed-out visitor, or one signed in as somebody else entirely (a
 *    shared machine), has to be able to open them. Each is gated by its own
 *    single-use token, checked in `@/lib/invitations` and `@/lib/accounts`.
 *  - `/pay` is the client-facing payment link (`src/app/(public)/pay/[token]`):
 *    the recipient has no Finvoyce account at all, so there is no session to
 *    check here in the first place. It is gated by its own per-document
 *    token, looked up in `@/lib/public-links/payment.ts` — a wrong or
 *    tampered token simply fails to resolve a document, it never falls back
 *    to someone else's.
 *
 * None of this weakens the proxy's own rule that it is "not the
 * authorization boundary" (see the module comment) — these routes simply
 * supply their own, the same way every Server Action already does.
 */
const SELF_GATED_PATHS = [
  "/setup",
  "/invite",
  "/reset",
  "/forgot-password",
  "/verify",
  "/pay",
  // Public, but reachable signed-in too: a free account has to be able to open
  // it to upgrade, and a signed-out visitor to see it before deciding. Neither
  // direction should be redirected, which is exactly what self-gated means.
  "/pricing",
  // The public compliance pages (Stripe requires reachable URLs). Public, but
  // listed here so a signed-in owner is not bounced to /dashboard when they
  // open one, and a signed-out visitor (or Stripe's reviewer) is not sent to
  // /login. Same reasoning as /pricing above.
  "/terms",
  "/privacy",
  "/refunds",
  "/support",
  // The social share card. It has no file extension, so the matcher does not
  // exclude it the way it does robots.txt/sitemap.xml — and a crawler fetching
  // it has no session, so without this it would be 307'd to /login and every
  // shared link would render cardless.
  "/opengraph-image",
];

/** Where a signed-in request for `/` and for `/login` is sent. */
const HOME_PATH = "/dashboard";

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

function isSelfGated(pathname: string): boolean {
  return SELF_GATED_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/**
 * The response for "the session store is unreachable".
 *
 * The previous behaviour was to trust the cookie's *shape* and let the request
 * through, on the reasoning that the data layer would refuse anyway. It does —
 * but the user then meets a render failure deep inside a page instead of an
 * answer, and any well-formed 64-hex-character string gets that far. A 503 says
 * what is actually true, is cacheable by nothing, and tells a self-hosting
 * operator where to look. `/login` is exempt: it is worth rendering so the
 * message arrives on the page a signed-out user already expects.
 */
function degradedResponse(): NextResponse {
  return new NextResponse(
    "Finvoyce cannot reach its database, so it cannot verify who you are. No data has been changed. Try again in a moment.",
    {
      status: 503,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
        "retry-after": "10",
      },
    },
  );
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname, search, searchParams } = request.nextUrl;

  /**
   * `/?demo=1` — the one exemption from the signed-in bounce.
   *
   * `/` is the guest invoice builder, and the people most likely to need to
   * look at it are exactly the people who can never reach it: the owner
   * demoing the product, and anyone fixing the builder, are permanently signed
   * in and get 307'd to `/dashboard` before the page renders. A search param
   * rather than a second path, so there is no extra URL to keep working; and
   * pinned to `/` alone, so it can never loosen `/login` or anything else that
   * `PUBLIC_PATHS` covers. It grants nothing — `/` is public either way.
   */
  const demoingBuilder = pathname === "/" && searchParams.get("demo") === "1";

  // Self-gated routes answer for themselves — see `SELF_GATED_PATHS` — so
  // they skip every rule below, in both the authenticated and signed-out
  // directions, and never touch the session lookup at all.
  if (isSelfGated(pathname)) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  // Cheap structural rejection first: a junk cookie never reaches the database.
  const plausible = looksLikeSessionToken(token);

  let authenticated = false;
  let checked = false;
  let degraded = false;

  if (plausible) {
    try {
      // Imported lazily so a request with no cookie at all never even loads the
      // Postgres client, and so a resolution failure degrades to the fallback
      // below rather than taking every route down.
      const { lookupSessionByToken, touchSession } = await import("@/lib/auth/store");

      const context = await lookupSessionByToken(token);
      checked = true;
      authenticated = context !== null;

      // Slide the 30-day window, at most once an hour per session, so an
      // actively used session never expires under the user.
      if (
        context &&
        Date.now() - context.session.lastUsedAt.getTime() > SESSION_TOUCH_INTERVAL_MS
      ) {
        await touchSession(context.session.id);
      }
    } catch (error) {
      // The session store is unreachable. Nobody is signed out — the cookie is
      // untouched and will resolve again the moment Postgres answers — but the
      // request is not waved through either: see `degradedResponse`.
      console.error("Session lookup failed; serving a degraded response.", error);
      degraded = true;
      authenticated = false;
      checked = false;
    }
  }

  if (isPublic(pathname)) {
    // Only bounce away from /login on a *confirmed* session. Without one the
    // cookie has not been proven live, and sending it to /dashboard risks a
    // ping-pong with `requireUser()`.
    if (checked && authenticated && !demoingBuilder) {
      return NextResponse.redirect(new URL(HOME_PATH, request.url));
    }
    return clearDeadCookie(NextResponse.next(), checked && !authenticated);
  }

  if (degraded) return degradedResponse();

  if (!authenticated) {
    // `pathname` is never "/" here — it is handled above, by `isPublic`.
    const url = new URL("/login", request.url);
    // `next` is re-validated in the login action; it can only ever be a path.
    url.searchParams.set("next", `${pathname}${search}`);
    return clearDeadCookie(NextResponse.redirect(url), checked);
  }

  return NextResponse.next();
}

/**
 * Expires a cookie whose session no longer exists, so the browser stops sending
 * it and `/login` renders instead of bouncing.
 */
function clearDeadCookie(response: NextResponse, shouldClear: boolean): NextResponse {
  if (shouldClear) {
    response.cookies.set(SESSION_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
  }
  return response;
}
