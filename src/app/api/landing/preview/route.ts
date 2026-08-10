/**
 * `POST /api/landing/preview` — the live sheet beside the signed-out builder.
 *
 * `/api/documents/preview`'s anonymous twin, and the only endpoint on the whole
 * application a caller with no session can reach with a body of their choosing.
 * Everything the authenticated route gets from the session — a business to scope
 * to, a number to peek at, a user to log — is absent here, so what it gains
 * instead is a size cap, a throttle and a hard rule about which renderer it may
 * call. Same 204-not-400 behaviour: the body arrives on a keystroke debounce, so
 * a half-typed "1." is ordinary traffic and the browser keeps its last good
 * sheet rather than being shown a failure mid-word.
 *
 * Two rules that only exist because nobody is signed in:
 *
 *  - **HTML only, never `renderDocumentPdf`.** A PDF is a live Chromium tab
 *    laying out a page, capped at four concurrent renders for the whole process
 *    (`@/lib/render/render`); handing that to the open internet would let one
 *    visitor starve every paying customer's download. `renderDocumentHtml` is
 *    `renderToStaticMarkup` and a string — Chromium stays unreachable without a
 *    session.
 *  - **`text/plain`, not `text/html`.** The response is built from the caller's
 *    own input, so serving it as same-origin HTML would be a stored-XSS vector
 *    for anyone who can talk someone into opening the URL. The client puts it in
 *    a `sandbox=""` iframe's `srcDoc`, which does not consult the content type.
 *    The `content-security-policy` below covers the same case from the other
 *    side, for a browser that navigates here directly.
 */

import { consumeAttempt, requesterIp } from "@/lib/auth/rate-limit";
import { defaultScheme, renderNumber } from "@/lib/documents/numbering";
import { GUEST_DOCUMENT_TYPE, guestDraftSchema } from "@/lib/landing/draft";
import { renderDocumentHtml } from "@/lib/render/render";
import { buildGuestRenderModel } from "@/lib/render/guest-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `guestDraftSchema` bounds every field and caps lines at `GUEST_MAX_LINES`, but
 * none of that applies until `JSON.parse` has already chewed through whatever
 * arrived. 640 KB is roughly one maximal draft: `GUEST_LOGO_MAX_BYTES` is 400 KB
 * of base64 on its own, and the twenty lines and text fields around it cannot
 * reach the rest.
 */
const MAX_BODY_BYTES = 640 * 1024;

/**
 * Deliberately loose. This guards a `renderToStaticMarkup` of a twenty-line
 * document — microseconds, no database, no browser — so the number that matters
 * is not "what is safe" but "what does a real office look like": one NATed
 * address can be a whole company, and a landing page that throttles a genuine
 * team into a stuck preview has cost more than the renders it saved.
 *
 * The client debounces at 400 ms, so one visitor typing without pause for a
 * solid minute is 150 requests. Ten a second leaves room for several of those at
 * once behind one address, plus everyone else on the same office link, and is
 * still a load this endpoint does not notice. The ceiling that matters for
 * *cost* is the PDF renderer, and an anonymous caller cannot reach it.
 */
const PREVIEW_MAX_RENDERS = 600;

/**
 * One minute rather than the fifteen the login and signup buckets use. A
 * throttled visitor is not an attacker being locked out, they are someone
 * typing; the client retries every few seconds, and the worst case has to be a
 * sheet that catches up shortly, not one that stays frozen for a quarter of an
 * hour.
 */
const PREVIEW_WINDOW_MS = 60 * 1000;

/**
 * The number on the guest sheet.
 *
 * Fixed, and no numbering table is consulted: `allocateNumber` and even
 * `peekNextNumber` need a business, and an anonymous visitor has none. The real
 * number is allocated from the account's own sequence when the draft is claimed
 * (`claimGuestDraftAction`), which is also the first moment there is a sequence
 * to allocate from. A blank number box would leave a visible hole in the sheet
 * for no reason, so it shows a plausible one.
 *
 * Derived from the built-in scheme rather than written out, so the shape on the
 * landing sheet is the shape the claimed invoice actually gets. A hardcoded
 * second spelling drifts the moment the default format or padding changes, and
 * the visitor would notice the number they were shown was not the number they
 * received.
 */
function sampleNumber(): string {
  return renderNumber(defaultScheme(GUEST_DOCUMENT_TYPE), 1);
}

/**
 * `default-src 'none'` is for the direct-navigation case only — the sheet is
 * self-contained (inline `<style>`, a `data:` logo), so the policy costs the
 * iframe nothing while making a hostile draft inert if someone opens the
 * endpoint as a page.
 */
const SHEET_HEADERS = {
  "content-type": "text/plain; charset=utf-8",
  "x-content-type-options": "nosniff",
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'",
} as const;

function nothingNew(): Response {
  return new Response(null, { status: 204 });
}

export async function POST(request: Request): Promise<Response> {
  /*
   * ponytail: the in-process Map behind `consumeAttempt` is per-instance and
   * per-process — a redeploy resets it, and on the free tier so does a
   * spin-down after fifteen idle minutes. That makes this a speed bump, not a
   * wall: it stops a loop hammering a live instance, it does not stop a
   * determined attacker who can wait or spread across instances. Redis is the
   * upgrade path (the app already runs one), keyed the same way, the moment
   * this endpoint is worth attacking.
   */
  const limit = consumeAttempt(
    "landing-preview",
    await requesterIp(),
    PREVIEW_MAX_RENDERS,
    PREVIEW_WINDOW_MS,
  );
  if (!limit.allowed) {
    return new Response("Too many previews. Try again in a moment.", {
      status: 429,
      headers: { ...SHEET_HEADERS, "retry-after": String(limit.retryAfterSeconds) },
    });
  }

  /*
   * Refuse on the declared length *before* reading. `request.text()` buffers
   * every byte the caller sent before any check of ours can run, so a check
   * after it bounds parsing cost while leaving reading cost unbounded — on the
   * one endpoint in this application that an anonymous caller can reach. The
   * length check after it stays, because `content-length` is the caller's
   * claim about the body, not a measurement of it.
   */
  const declared = Number(request.headers.get("content-length"));
  if (!Number.isFinite(declared) || declared > MAX_BODY_BYTES) return nothingNew();

  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return nothingNew();

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return nothingNew();
  }

  const parsed = guestDraftSchema.safeParse((json as { draft?: unknown } | null)?.draft);
  if (!parsed.success) return nothingNew();

  try {
    const html = await renderDocumentHtml(
      buildGuestRenderModel(parsed.data, { number: sampleNumber() }),
    );

    return new Response(html, { status: 200, headers: SHEET_HEADERS });
  } catch (error) {
    // `calculateDocumentTotals` throws on figures the money engine cannot parse,
    // which is what mid-typing looks like — the browser keeps its last good
    // sheet. Nothing identifying is logged: there is no user, and the requester's
    // IP is a throttle key, not something to write into an error log.
    console.error("Guest preview render failed", error);
    return nothingNew();
  }
}
