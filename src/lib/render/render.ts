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
import puppeteer, { type Browser } from "puppeteer";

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
// between tenants or a hard concurrency cap should pool browsers instead.
let browserPromise: Promise<Browser> | null = null;

function launchBrowser(): Promise<Browser> {
  return puppeteer.launch({
    headless: true,
    // Chromium's own sandbox is unavailable in most container and CI
    // environments (including this one); Puppeteer's own process isolation
    // between page and browser is what actually protects the host here.
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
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

/** Closes the shared browser. For tests and graceful shutdown only. */
export async function closeRenderBrowser(): Promise<void> {
  const current = browserPromise;
  browserPromise = null;
  if (current) {
    await (await current).close().catch(() => {});
  }
}

/**
 * The downloaded PDF (§4.2). Print resolution, correct page size and margins,
 * repeating table headers — all driven by `theme.page` through the `@page`
 * rule `pageCss` emits, which `preferCSSPageSize` tells Chromium to honour
 * instead of a JS-supplied format/margin that could disagree with it.
 */
export async function renderDocumentPdf(
  model: DocumentRenderModel,
  options?: RenderOptions,
): Promise<Buffer> {
  const html = await renderDocumentPrintHtml(model, options);
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    // No network requests to wait for — the logo is an inlined `data:` URI —
    // so "load" (image decode included) is enough, and it is also the widest
    // `waitUntil` value `setContent` accepts.
    await page.setContent(html, { waitUntil: "load" });
    await page.emulateMediaType("print");
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
    return Buffer.from(pdf);
  } finally {
    await page.close().catch(() => {});
  }
}
