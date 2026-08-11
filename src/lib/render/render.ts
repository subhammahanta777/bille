/**
 * The three outputs (§5.1.3). One component tree (`./document-template.tsx`),
 * one page-chrome function per mode (`./styles.ts#pageCss`), three thin
 * wrappers below. Nothing here formats a number or picks a colour — that
 * already happened in `./format.ts` and `./styles.ts` — so the preview, the
 * email and the PDF cannot drift from each other.
 *
 * Deliberately has no `server-only` guard: it does no I/O beyond Puppeteer's
 * own subprocess, so the identity test in `./render.test.ts` can import it
 * directly under plain `vitest run`, the same way `src/lib/money` is tested.
 * Reading the document out of the database and into a {@link DocumentRenderModel}
 * is a separate concern — see `./view.ts`, which *does* carry the guard.
 */

import * as React from "react";
import puppeteer, { type Browser, type Page } from "puppeteer";

import { DocumentSheet } from "./document-template";
import { documentFileTitle } from "./format";
import { pageCss } from "./styles";
import { documentTitle } from "./theme";
import type { DocumentRenderModel, RenderMode, RenderOptions } from "./types";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * The full HTML page for one mode. Shared by all three public renderers so the
 * only thing that can differ between a preview, an email and a PDF is the
 * chrome `pageCss` puts around the identical `<DocumentSheet>` markup.
 *
 * `react-dom/server` is imported dynamically (not at module top level): this
 * module is reachable from Server Components and Route Handlers (the preview
 * on `/pay/[token]`, the PDF routes, email delivery), and Next 16 refuses to
 * bundle a *static* `react-dom/server` import that far into the App Router's
 * module graph — "You're importing a component that imports react-dom/server"
 * — which aborts the build outright. Deferring it behind `await import(...)`
 * keeps it out of that static graph without changing behaviour; the same
 * pattern is already used in `src/lib/export/pdf.ts#printableHtml`.
 */
async function documentHtmlDocument(
  model: DocumentRenderModel,
  mode: RenderMode,
  options?: RenderOptions,
): Promise<string> {
  const { view, theme } = model;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const markup = renderToStaticMarkup(
    React.createElement(DocumentSheet, { model, mode, options }),
  );
  const title = documentFileTitle(view.business.name, documentTitle(theme, view.documentType), view.number);
  const css = pageCss(theme, mode);
  const head = `<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${escapeHtml(title)}</title><style>${css}</style>`;

  if (mode === "email") {
    // Wrapped in an outer 100%-width table — the one layout primitive every
    // email client centers reliably — rather than the `<div>` a browser would
    // use, so Outlook's Word rendering engine gets the same result as Gmail.
    const width = options?.emailWidthPx ?? 640;
    return `<!doctype html><html lang="${escapeHtml(view.locale)}"><head>${head}</head><body style="margin:0;padding:0;background-color:${theme.colors.secondary};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:${theme.colors.secondary};"><tr><td align="center" style="padding:24px 12px;"><table role="presentation" width="${width}" cellpadding="0" cellspacing="0" border="0" style="width:${width}px;max-width:100%;">${markup}</table></td></tr></table></body></html>`;
  }

  return `<!doctype html><html lang="${escapeHtml(view.locale)}"><head>${head}</head><body>${markup}</body></html>`;
}

/** The on-screen preview: a browser tab rendering the document on its own page. */
export async function renderDocumentHtml(
  model: DocumentRenderModel,
  options?: RenderOptions,
): Promise<string> {
  return documentHtmlDocument(model, "preview", options);
}

/** Email-safe HTML: table layout, inline styles, no `<div>` in the body. */
export async function renderDocumentEmailHtml(
  model: DocumentRenderModel,
  options?: RenderOptions,
): Promise<string> {
  return documentHtmlDocument(model, "email", options);
}

/**
 * What gets handed to Chromium for print. Exported (not just used internally
 * by {@link renderDocumentPdf}) so callers — and the identity test — can
 * compare it against {@link renderDocumentHtml} without spawning a browser.
 */
export async function renderDocumentPrintHtml(
  model: DocumentRenderModel,
  options?: RenderOptions,
): Promise<string> {
  return documentHtmlDocument(model, "print", options);
}

/* -------------------------------------------------------------------------- */
/* PDF                                                                        */
/* -------------------------------------------------------------------------- */

// ponytail: one shared browser instance for the life of the process, relaunched
// lazily if it dies. A crashed render leaks nothing (each call gets its own
// page/tab and closes it), but a heavier deployment that wants isolation
// between tenants should pool browsers instead.
let browserPromise: Promise<Browser> | null = null;

function launchBrowser(): Promise<Browser> {
  return puppeteer.launch({
    headless: true,
    // Chromium's own sandbox is unavailable in most container and CI
    // environments (including this one); Puppeteer's own process isolation
    // between page and browser is what actually protects the host here.
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
    // Puppeteer's default is three minutes: a CDP command that never answers
    // — a tab wedged on a pathological layout, a Chromium that half-died —
    // holds its caller, its request and one of the slots counted below for
    // all of it. Nothing here legitimately takes longer than a few seconds,
    // so a request-shaped ceiling turns a hang into a failure.
    protocolTimeout: 30_000,
  });
}

async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = launchBrowser();
  }
  try {
    const browser = await browserPromise;
    if (!browser.connected) throw new Error("Render browser disconnected.");
    return browser;
  } catch (error) {
    browserPromise = null;
    throw error;
  }
}

/**
 * Runs `work` on a fresh tab of the shared browser, closing it afterwards.
 *
 * Exported because this is not the only Puppeteer pipeline in the application:
 * `src/lib/export/pdf.ts` renders the single-document export and used to launch
 * a browser of its own. On the free-tier instance this deploys to (render.yaml:
 * `plan: free`, 512 MB) a second Chromium is most of the container, so both
 * pipelines now go through here and share one.
 *
 * The 15s default bounds every CDP call `work` makes — the page has nothing to
 * fetch, so anything approaching it is a wedged tab, not a slow one.
 */
export async function withRenderPage<T>(work: (page: Page) => Promise<T>): Promise<T> {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    page.setDefaultTimeout(15_000);
    return await work(page);
  } finally {
    await page.close().catch(() => {});
  }
}

/** Closes the shared browser. For tests and graceful shutdown only. */
export async function closeRenderBrowser(): Promise<void> {
  const current = browserPromise;
  browserPromise = null;
  if (current) {
    await (await current).close().catch(() => {});
  }
}

/**
 * Thrown when a PDF render arrives while the ceiling below is already taken.
 *
 * Its own class so a route handler can tell "come back in a second" apart from
 * "this document cannot be rendered" and answer 503 rather than 502 — the two
 * mean opposite things to whoever is looking at the logs.
 */
export class RenderBusyError extends Error {
  constructor() {
    super("The renderer is busy. Try that download again in a moment.");
    this.name = "RenderBusyError";
  }
}

// ponytail: a bare in-flight count, not a queue — over the ceiling the caller
// is turned away rather than parked behind a tab it will wait on for as long
// as the protocol timeout allows. Every concurrent render is now a tab in the
// one shared browser rather than a browser of its own, but a tab laying out a
// full document is still real memory, and this ships to one free-tier instance
// (render.yaml: `plan: free`, shared CPU, 512 MB) that only affords a couple of
// them alongside the app itself. A deployment with real headroom wants a
// bounded queue with a wait timeout, so a burst is slow instead of refused;
// that is a different piece of code.
const MAX_CONCURRENT_PDFS = 2;
let inFlightPdfs = 0;

/**
 * Runs `work` inside the process-wide PDF budget, or refuses.
 *
 * Exported because this is not the only Puppeteer pipeline in the application:
 * `src/lib/export/pdf.ts` renders the single-document export. A ceiling that
 * only one of the two respects is not a ceiling — the container can still be
 * filled by the path that does not check. Every caller that starts a Chromium
 * render goes through here.
 *
 * Checked and claimed with no `await` in between, which is the whole reason a
 * plain counter is safe: nothing else can interleave between the two.
 */
export async function withRenderSlot<T>(work: () => Promise<T>): Promise<T> {
  if (inFlightPdfs >= MAX_CONCURRENT_PDFS) throw new RenderBusyError();
  inFlightPdfs += 1;
  try {
    return await work();
  } finally {
    inFlightPdfs -= 1;
  }
}

/**
 * The downloaded PDF (§4.2). Print resolution, correct page size and margins,
 * repeating table headers — all driven by `theme.page` through the `@page`
 * rule `pageCss` emits, which `preferCSSPageSize` tells Chromium to honour
 * instead of a JS-supplied format/margin that could disagree with it.
 *
 * Throws {@link RenderBusyError} when too many renders are already running.
 */
export async function renderDocumentPdf(
  model: DocumentRenderModel,
  options?: RenderOptions,
): Promise<Buffer> {
  return withRenderSlot(async () => {
    const html = await renderDocumentPrintHtml(model, options);
    return withRenderPage(async (page) => {
      // No network requests to wait for — the logo is an inlined `data:` URI,
      // which `buildLogo` in `./view.ts` enforces rather than assumes — so
      // "load" (image decode included) is enough, and it is also the widest
      // `waitUntil` value `setContent` accepts.
      await page.setContent(html, { waitUntil: "load" });
      await page.emulateMediaType("print");
      const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
      return Buffer.from(pdf);
    });
  });
}
