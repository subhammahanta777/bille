/**
 * The email chassis: the branded shell every template renders inside, plus the
 * handful of block components they compose from.
 *
 * Three constraints shape all of it, and they are not negotiable in email:
 *
 *  1. **Tables, not divs.** Outlook's Word rendering engine ignores float,
 *     flex and grid. Layout is nested `<table role="presentation">`.
 *  2. **Inline styles.** Gmail's clipped view, Yahoo and several corporate
 *     gateways drop `<style>`. Every rule that must survive is on the element.
 *     The one `<style>` block carries progressive enhancement only — the
 *     responsive rules and dark-mode hints — so its removal degrades nothing.
 *  3. **A plain-text alternative is not optional.** Every template returns one,
 *     and it is written to read as a letter, not as a stripped tag soup.
 *
 * Width is fluid up to a 600px reading column, so a phone shows the same
 * content without the horizontal scroll that kills tap targets.
 */

import type { EmailBrand } from "../types";
import { COLOR, CONTENT_WIDTH, FONT_STACK, RADIUS, SPACE, TYPE } from "./tokens";

/**
 * Escapes text for HTML.
 *
 * Every interpolation of caller data in every template goes through this. A
 * client called `Smith & Sons <Ltd>` is a name, not markup, and a covering note
 * is typed by a human who may reasonably type a `<`.
 */
export function esc(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * A URL that is safe to put in `href`.
 *
 * Only http(s) and mailto survive; anything else (notably `javascript:`) is
 * replaced with `#`. Links in transactional mail are always absolute URLs the
 * application built, but this module cannot see who is calling it.
 */
export function safeUrl(url: string | null | undefined): string {
  if (!url) return "#";
  const trimmed = url.trim();
  if (/^(https?:|mailto:)/i.test(trimmed)) return esc(trimmed);
  return "#";
}

/** Collapses whitespace so a template literal's indentation never ships. */
function tidy(text: string): string {
  return text.replace(/\n[ \t]+/g, "\n").trim();
}

/* -------------------------------------------------------------------------- */
/* Blocks                                                                     */
/* -------------------------------------------------------------------------- */

/** A paragraph of body copy. */
export function paragraph(html: string, options: { muted?: boolean } = {}): string {
  const color = options.muted ? COLOR.inkMuted80 : COLOR.ink;
  return `<p style="margin:0 0 ${SPACE.md}px;${TYPE.body}color:${color};">${html}</p>`;
}

/** The one heading a message gets, above the copy. */
export function heading(text: string): string {
  return `<h1 style="margin:0 0 ${SPACE.md}px;${TYPE.tagline}color:${COLOR.ink};font-family:${FONT_STACK};">${esc(
    text,
  )}</h1>`;
}

/**
 * The primary action.
 *
 * A `<td>` with a background and a pill radius, because a styled `<a>` loses
 * its background in Outlook. Action Blue, `--radius-pill`, no shadow — the
 * button grammar from the design doc, transcribed.
 */
export function button(label: string, url: string): string {
  return tidy(`
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 ${SPACE.md}px;">
      <tr>
        <td align="center" bgcolor="${COLOR.primary}" style="border-radius:${RADIUS.pill};">
          <a href="${safeUrl(url)}"
             style="display:inline-block;padding:12px 24px;${TYPE.bodyStrong}color:${COLOR.onPrimary};
                    text-decoration:none;border-radius:${RADIUS.pill};font-family:${FONT_STACK};">${esc(label)}</a>
        </td>
      </tr>
    </table>
  `);
}

/**
 * The same link again, spelled out.
 *
 * Half of all corporate mail gateways rewrite or strip buttons, and a person
 * reading in plain text has no button at all. Every template that renders a
 * button also renders this underneath it.
 */
export function fallbackLink(url: string): string {
  return tidy(`
    <p style="margin:0 0 ${SPACE.md}px;${TYPE.caption}color:${COLOR.inkMuted48};">
      If the button does not work, copy this link into your browser:<br>
      <a href="${safeUrl(url)}" style="color:${COLOR.primary};text-decoration:underline;word-break:break-all;">${esc(
        url,
      )}</a>
    </p>
  `);
}

/** A parchment panel — the "alternate surface before adding chrome" rule. */
export function panel(innerHtml: string): string {
  return tidy(`
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
           style="margin:0 0 ${SPACE.md}px;background-color:${COLOR.canvasParchment};border-radius:${RADIUS.lg};">
      <tr><td style="padding:${SPACE.md}px ${SPACE.lg}px;">${innerHtml}</td></tr>
    </table>
  `);
}

export interface DetailRow {
  label: string;
  value: string;
  /** Right-hand column in tabular numerals — for money and counts. */
  numeric?: boolean;
  /** Renders the row in `body-strong`, for a total. */
  strong?: boolean;
}

/** A label/value table: the invoice summary, the device that signed in. */
export function detailTable(rows: readonly DetailRow[]): string {
  const body = rows
    .map((row) => {
      const valueStyle = [
        row.strong ? TYPE.bodyStrong : TYPE.body,
        `color:${COLOR.ink};`,
        row.numeric ? "font-variant-numeric:tabular-nums;" : "",
      ].join("");
      return tidy(`
        <tr>
          <td style="padding:${SPACE.xs}px 0;border-bottom:1px solid ${COLOR.hairline};${TYPE.caption}color:${COLOR.inkMuted48};">${esc(
            row.label,
          )}</td>
          <td align="right" style="padding:${SPACE.xs}px 0;border-bottom:1px solid ${COLOR.hairline};${valueStyle}">${esc(
            row.value,
          )}</td>
        </tr>
      `);
    })
    .join("\n");

  return tidy(`
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
           style="margin:0 0 ${SPACE.md}px;border-collapse:collapse;">
      ${body}
    </table>
  `);
}

/** A quoted note the sender typed, kept visually distinct from our own copy. */
export function quotedNote(text: string): string {
  const html = esc(text).replace(/\r?\n/g, "<br>");
  return tidy(`
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 ${SPACE.md}px;">
      <tr>
        <td style="padding:0 0 0 ${SPACE.md}px;border-left:2px solid ${COLOR.hairline};${TYPE.body}color:${COLOR.inkMuted80};">${html}</td>
      </tr>
    </table>
  `);
}

/** A hairline rule, the system's separator. */
export function divider(): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 ${SPACE.md}px;"><tr><td style="border-top:1px solid ${COLOR.hairline};font-size:0;line-height:0;">&nbsp;</td></tr></table>`;
}

/** The small print under the copy — security caveats, expiry, provenance. */
export function finePrint(html: string): string {
  return `<p style="margin:0 0 ${SPACE.sm}px;${TYPE.finePrint}color:${COLOR.inkMuted48};">${html}</p>`;
}

/* -------------------------------------------------------------------------- */
/* The shell                                                                  */
/* -------------------------------------------------------------------------- */

export interface LayoutInput {
  brand: EmailBrand;
  /** Shown in the inbox preview line, before the body is opened. */
  preheader: string;
  /** Composed from the block helpers above. */
  bodyHtml: string;
  /** Optional legal or contextual line under the divider in the footer. */
  footerNote?: string;
}

/**
 * Wraps a body in the branded chassis.
 *
 * The outer table paints the parchment page, the inner one is the 600px canvas
 * card. The masthead is the business name set in the display face — a wordmark
 * beats a remote image, which most clients block by default and which would
 * make the first impression of every email a broken-image icon.
 */
export function renderLayout({ brand, preheader, bodyHtml, footerNote }: LayoutInput): string {
  const year = new Date().getUTCFullYear();
  const address = brand.addressLines.filter(Boolean).map(esc).join(" · ");

  const footerLinks = [
    brand.websiteUrl
      ? `<a href="${safeUrl(brand.websiteUrl)}" style="color:${COLOR.primary};text-decoration:none;">${esc(
          brand.websiteUrl.replace(/^https?:\/\//i, ""),
        )}</a>`
      : "",
    brand.supportEmail
      ? `<a href="mailto:${esc(brand.supportEmail)}" style="color:${COLOR.primary};text-decoration:none;">${esc(
          brand.supportEmail,
        )}</a>`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return tidy(`<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "https://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="https://www.w3.org/1999/xhtml" lang="en">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light" />
<meta name="supported-color-schemes" content="light" />
<title>${esc(brand.businessName)}</title>
<style type="text/css">
  /* Progressive enhancement only. Everything load-bearing is inlined. */
  body { margin:0; padding:0; width:100% !important; }
  img { border:0; outline:none; text-decoration:none; }
  table { border-collapse:collapse; }
  a { color:${COLOR.primary}; }
  @media only screen and (max-width:620px) {
    .bille-card { width:100% !important; border-radius:0 !important; }
    .bille-pad { padding-left:20px !important; padding-right:20px !important; }
    .bille-title { font-size:19px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${COLOR.canvasParchment};">
<div style="display:none;font-size:1px;color:${COLOR.canvasParchment};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${esc(
    preheader,
  )}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${COLOR.canvasParchment};">
  <tr>
    <td align="center" style="padding:${SPACE.xl}px ${SPACE.sm}px;">
      <table role="presentation" class="bille-card" width="${CONTENT_WIDTH}" cellpadding="0" cellspacing="0" border="0"
             style="width:${CONTENT_WIDTH}px;max-width:100%;background-color:${COLOR.canvas};border-radius:${RADIUS.lg};border:1px solid ${COLOR.hairline};">
        <tr>
          <td class="bille-pad" style="padding:${SPACE.lg}px ${SPACE.xl}px ${SPACE.sm}px;border-bottom:1px solid ${COLOR.dividerSoft};">
            <span class="bille-title" style="${TYPE.bodyStrong}color:${COLOR.ink};font-family:${FONT_STACK};">${esc(
              brand.businessName,
            )}</span>
          </td>
        </tr>
        <tr>
          <td class="bille-pad" style="padding:${SPACE.lg}px ${SPACE.xl}px ${SPACE.xs}px;font-family:${FONT_STACK};">
            ${bodyHtml}
          </td>
        </tr>
        <tr>
          <td class="bille-pad" style="padding:${SPACE.sm}px ${SPACE.xl}px ${SPACE.lg}px;border-top:1px solid ${COLOR.dividerSoft};font-family:${FONT_STACK};">
            ${
              footerNote
                ? `<p style="margin:0 0 ${SPACE.xs}px;${TYPE.finePrint}color:${COLOR.inkMuted48};">${esc(footerNote)}</p>`
                : ""
            }
            ${
              footerLinks
                ? `<p style="margin:0 0 ${SPACE.xxs}px;${TYPE.finePrint}color:${COLOR.inkMuted48};">${footerLinks}</p>`
                : ""
            }
            ${
              address
                ? `<p style="margin:0 0 ${SPACE.xxs}px;${TYPE.finePrint}color:${COLOR.inkMuted48};">${address}</p>`
                : ""
            }
            <p style="margin:0;${TYPE.finePrint}color:${COLOR.inkMuted48};">© ${year} ${esc(
              brand.businessName,
            )}</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`);
}

/* -------------------------------------------------------------------------- */
/* Plain text                                                                 */
/* -------------------------------------------------------------------------- */

export interface TextLayoutInput {
  brand: EmailBrand;
  /** Paragraphs and blocks, already written as prose. Empty entries are gaps. */
  lines: readonly string[];
  footerNote?: string;
}

/**
 * The plain-text alternative.
 *
 * Written, not generated from the HTML: a `strip_tags` of a table layout reads
 * like a ransom note, and this part is what a screen reader in a text-only
 * client and every deliverability scorer actually sees.
 */
export function renderTextLayout({ brand, lines, footerNote }: TextLayoutInput): string {
  const footer = [
    footerNote ?? "",
    brand.websiteUrl ?? "",
    brand.supportEmail ?? "",
    brand.addressLines.filter(Boolean).join(", "),
    `© ${new Date().getUTCFullYear()} ${brand.businessName}`,
  ].filter((line) => line !== "");

  return [
    brand.businessName,
    "".padEnd(Math.min(brand.businessName.length, 60), "="),
    "",
    ...lines,
    "",
    "--",
    ...footer,
    "",
  ].join("\n");
}

/** "Hi Alex," — or "Hello," when the name is not known. */
export function greeting(name: string | null | undefined): string {
  const trimmed = (name ?? "").trim();
  return trimmed === "" ? "Hello," : `Hi ${trimmed},`;
}
