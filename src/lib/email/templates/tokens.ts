/**
 * The design tokens, transcribed for email.
 *
 * `src/app/globals.css` is the source of truth for the product UI, but an email
 * client cannot resolve `var(--color-primary)` — Outlook strips custom
 * properties, and half the market strips `<style>` entirely. Every value below
 * is therefore a literal copy of a token from that file, kept in one place so a
 * template never types a hex inline and a token change has exactly one edit
 * site here.
 *
 * The rules from DESIGN-apple.md hold in the inbox as they do on screen:
 * Action Blue is the only interactive colour, there are no gradients, there is
 * no second accent, and the single shadow in the system is reserved for
 * imagery — so nothing here casts one.
 */

export const COLOR = {
  /** --color-primary */
  primary: "#0066cc",
  /** --color-on-primary */
  onPrimary: "#ffffff",
  /** --color-ink */
  ink: "#1d1d1f",
  /** --color-ink-muted-80 */
  inkMuted80: "#333333",
  /** --color-ink-muted-48 */
  inkMuted48: "#7a7a7a",
  /** --color-hairline */
  hairline: "#e0e0e0",
  /** --color-divider-soft */
  dividerSoft: "#f0f0f0",
  /** --color-canvas */
  canvas: "#ffffff",
  /** --color-canvas-parchment */
  canvasParchment: "#f5f5f7",
  /** --color-surface-pearl */
  surfacePearl: "#fafafc",
  /** --color-surface-black */
  surfaceBlack: "#000000",
  /** --color-on-dark */
  onDark: "#ffffff",
} as const;

/**
 * The font stack. Web fonts do not load reliably in mail clients, so this is
 * the system stack `--font-text` falls back to, with Helvetica/Arial at the end
 * for the Windows clients that have neither.
 */
// Single quotes only: this lands inside double-quoted style="" attributes,
// where an inner double quote truncates the attribute and kills the declaration.
export const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** The type ladder, size / line-height / letter-spacing / weight. */
export const TYPE = {
  displayMd: "font-size:34px;line-height:1.15;letter-spacing:-0.374px;font-weight:600;",
  tagline: "font-size:21px;line-height:1.19;letter-spacing:0.231px;font-weight:600;",
  bodyStrong: "font-size:17px;line-height:1.24;letter-spacing:-0.374px;font-weight:600;",
  body: "font-size:17px;line-height:1.47;letter-spacing:-0.374px;font-weight:400;",
  caption: "font-size:14px;line-height:1.43;letter-spacing:-0.224px;font-weight:400;",
  captionStrong: "font-size:14px;line-height:1.29;letter-spacing:-0.224px;font-weight:600;",
  buttonUtility: "font-size:14px;line-height:1.29;letter-spacing:-0.224px;font-weight:400;",
  finePrint: "font-size:12px;line-height:1.4;letter-spacing:-0.12px;font-weight:400;",
} as const;

/** Named spacing, in the units email actually understands. */
export const SPACE = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 17,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

/** The radius grammar. Actions are pills, cards are 18px, utility is 8px. */
export const RADIUS = {
  sm: "8px",
  md: "11px",
  lg: "18px",
  pill: "9999px",
} as const;

/** The reading column. 600px is the widest an email may be and stay safe. */
export const CONTENT_WIDTH = 600;
