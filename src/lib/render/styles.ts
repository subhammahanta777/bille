/**
 * The document stylesheet, computed from a {@link RenderTheme}.
 *
 * Everything here is an **inline style object**. That is not an email
 * concession that leaked into the other outputs — it is the mechanism that
 * makes §5.1.3 true: an inline style cannot be overridden by a host page, cannot
 * be stripped by an email client, and cannot drift between a `<style>` block
 * the preview loads and one the PDF does not. The same object literal is
 * serialised into the preview, the email and the print HTML.
 *
 * Sizes are in **points**. A point is the same length in Chromium's print
 * pipeline as it is on screen, so a 10pt table row measures the same in the PDF
 * as in the preview; pixels would not.
 *
 * There is exactly one source of colour and type here: the theme argument. No
 * literal hex, no literal font stack, no `!important`.
 */

import type * as React from "react";

import type { RenderTheme } from "./types";

/** Points, rounded to 2dp so serialised styles are byte-stable. */
function pt(value: number): string {
  return `${Math.round(value * 100) / 100}pt`;
}

export interface DocumentStyles {
  body: React.CSSProperties;
  sheet: React.CSSProperties;
  headerRow: React.CSSProperties;
  logoImage: React.CSSProperties;
  title: React.CSSProperties;
  titleNumber: React.CSSProperties;
  stamp: React.CSSProperties;
  sectionLabel: React.CSSProperties;
  partyCell: React.CSSProperties;
  partyName: React.CSSProperties;
  partyLine: React.CSSProperties;
  metaTable: React.CSSProperties;
  metaLabel: React.CSSProperties;
  metaValue: React.CSSProperties;
  itemsTable: React.CSSProperties;
  itemsHeadCell: React.CSSProperties;
  itemsCell: React.CSSProperties;
  itemsDescription: React.CSSProperties;
  numeric: React.CSSProperties;
  totalsLabel: React.CSSProperties;
  totalsValue: React.CSSProperties;
  totalsGrandLabel: React.CSSProperties;
  totalsGrandValue: React.CSSProperties;
  totalsRule: React.CSSProperties;
  panel: React.CSSProperties;
  panelTitle: React.CSSProperties;
  panelBody: React.CSSProperties;
  detailKey: React.CSSProperties;
  detailValue: React.CSSProperties;
  signatureLine: React.CSSProperties;
  signatureCaption: React.CSSProperties;
  footer: React.CSSProperties;
  footerStrong: React.CSSProperties;
  watermark: React.CSSProperties;
  spacer: (points: number) => React.CSSProperties;
}

/**
 * Tabular figures, so a money column lines up digit for digit.
 *
 * `fontVariantNumeric` is the modern spelling and `fontFeatureSettings` is the
 * one older rendering paths honour; both are set because a PDF that loses
 * column alignment is a PDF that looks wrong.
 */
export const TABULAR_NUMS: React.CSSProperties = {
  fontVariantNumeric: "tabular-nums",
  fontFeatureSettings: '"tnum" 1',
};

export function buildDocumentStyles(theme: RenderTheme): DocumentStyles {
  const { colors, fonts } = theme;

  const base = fonts.baseSizePt;
  const small = base * 0.86;
  const tiny = base * 0.78;
  const hairline = `0.75pt solid ${colors.border}`;

  // Layout template. `classic` is the untouched default (every existing document
  // resolves to it, so its branch must stay byte-for-byte identical); `compact`
  // tightens every padding knob via `density`; `modern` bands the header. Colours
  // still come only from the theme, so template and theme stay orthogonal.
  const layout = theme.layoutTemplateKey;
  const density = layout === "compact" ? 0.62 : 1;
  // `service` breathes a touch more; every other template keeps 1 (× 1 is exact
  // in IEEE-754, so classic's serialised padding is unchanged).
  const paddingScale = layout === "service" ? 1.1 : 1;

  const cellPadding = `${pt(base * 0.45 * density * paddingScale)} ${pt(base * 0.5 * density * paddingScale)}`;

  const bodyText: React.CSSProperties = {
    fontFamily: fonts.body,
    fontSize: pt(base),
    lineHeight: String(fonts.lineHeight),
    color: colors.text,
  };

  const styles: DocumentStyles = {
    body: {
      ...bodyText,
      margin: "0",
      padding: "0",
      backgroundColor: colors.background,
      WebkitTextSizeAdjust: "100%",
    },
    sheet: {
      ...bodyText,
      backgroundColor: colors.background,
      width: "100%",
      borderCollapse: "collapse",
    },
    headerRow:
      layout === "modern"
        ? {
            verticalAlign: "top",
            backgroundColor: colors.secondary,
            padding: `${pt(base * 0.9)} ${pt(base)}`,
            borderBottom: `2pt solid ${colors.primary}`,
          }
        : {
            verticalAlign: "top",
            paddingBottom: pt(base * 1.2 * density),
          },
    logoImage: {
      display: "block",
      width: pt(theme.logo.widthPt),
      maxWidth: "100%",
      height: "auto",
      border: "0",
    },
    title: {
      fontFamily: fonts.heading,
      fontSize: pt(fonts.headingSizePt),
      lineHeight: "1.1",
      fontWeight: 600,
      letterSpacing: pt(fonts.headingSizePt * -0.012),
      color: colors.primary,
      margin: "0",
    },
    titleNumber: {
      fontFamily: fonts.heading,
      fontSize: pt(base * 1.15),
      fontWeight: 600,
      color: colors.text,
      margin: "0",
      ...TABULAR_NUMS,
    },
    stamp: {
      display: "inline-block",
      padding: `${pt(tiny * 0.35)} ${pt(tiny * 0.8)}`,
      backgroundColor: colors.secondary,
      color: colors.mutedText,
      border: hairline,
      borderRadius: pt(tiny),
      fontFamily: fonts.body,
      fontSize: pt(tiny),
      fontWeight: 600,
      letterSpacing: "0.06em",
      textTransform: "uppercase",
    },
    sectionLabel: {
      fontFamily: fonts.body,
      fontSize: pt(tiny),
      fontWeight: 600,
      letterSpacing: "0.08em",
      textTransform: "uppercase",
      color: colors.mutedText,
      margin: `0 0 ${pt(tiny * 0.5)} 0`,
    },
    partyCell: {
      verticalAlign: "top",
      paddingRight: pt(base * density),
      paddingBottom: pt(base * density),
    },
    partyName: {
      fontFamily: fonts.heading,
      fontSize: pt(base * 1.1),
      fontWeight: 600,
      color: colors.text,
      margin: `0 0 ${pt(tiny * 0.35)} 0`,
    },
    partyLine: {
      margin: "0",
      fontSize: pt(small),
      lineHeight: String(fonts.lineHeight),
      color: colors.text,
    },
    metaTable: {
      borderCollapse: "collapse",
      width: "100%",
    },
    metaLabel: {
      fontSize: pt(small),
      color: colors.mutedText,
      textAlign: "left",
      padding: `${pt(tiny * 0.3)} ${pt(base * 0.6)} ${pt(tiny * 0.3)} 0`,
      whiteSpace: "nowrap",
    },
    metaValue: {
      fontSize: pt(small),
      color: colors.text,
      fontWeight: 600,
      textAlign: "right",
      padding: `${pt(tiny * 0.3)} 0`,
      whiteSpace: "nowrap",
      ...TABULAR_NUMS,
    },
    itemsTable: {
      width: "100%",
      borderCollapse: "collapse",
      fontSize: pt(base),
    },
    itemsHeadCell: {
      backgroundColor: colors.tableHeaderBackground,
      color: colors.tableHeaderText,
      fontFamily: fonts.body,
      fontSize: pt(tiny),
      fontWeight: 600,
      letterSpacing: "0.06em",
      textTransform: "uppercase",
      textAlign: "left",
      padding: cellPadding,
      borderBottom: `1pt solid ${colors.border}`,
    },
    itemsCell: {
      padding: cellPadding,
      borderBottom: hairline,
      color: colors.text,
      verticalAlign: "top",
      textAlign: "left",
    },
    itemsDescription: {
      whiteSpace: "pre-line",
    },
    numeric: {
      textAlign: "right",
      whiteSpace: "nowrap",
      ...TABULAR_NUMS,
    },
    totalsLabel: {
      fontSize: pt(small),
      color: colors.mutedText,
      textAlign: "right",
      padding: `${pt(tiny * 0.4)} ${pt(base * 0.6)} ${pt(tiny * 0.4)} 0`,
      whiteSpace: "nowrap",
    },
    totalsValue: {
      fontSize: pt(small),
      color: colors.text,
      textAlign: "right",
      padding: `${pt(tiny * 0.4)} 0`,
      whiteSpace: "nowrap",
      ...TABULAR_NUMS,
    },
    totalsGrandLabel: {
      fontFamily: fonts.heading,
      fontSize: pt(base * 1.05),
      fontWeight: 600,
      color: colors.text,
      backgroundColor: colors.totalsHighlight,
      textAlign: "right",
      padding: `${pt(base * 0.5)} ${pt(base * 0.6)} ${pt(base * 0.5)} ${pt(base * 0.6)}`,
      whiteSpace: "nowrap",
      borderTop: `1pt solid ${colors.primary}`,
    },
    totalsGrandValue: {
      fontFamily: fonts.heading,
      fontSize: pt(base * 1.25),
      fontWeight: 700,
      color: colors.primary,
      backgroundColor: colors.totalsHighlight,
      textAlign: "right",
      padding: `${pt(base * 0.5)} ${pt(base * 0.6)}`,
      whiteSpace: "nowrap",
      borderTop: `1pt solid ${colors.primary}`,
      ...TABULAR_NUMS,
    },
    totalsRule: {
      borderTop: hairline,
      padding: "0",
      fontSize: "0",
      lineHeight: "0",
    },
    panel: {
      backgroundColor: colors.secondary,
      border: hairline,
      borderRadius: pt(base * 0.6),
      padding: pt(base * 0.8),
      verticalAlign: "top",
    },
    panelTitle: {
      fontFamily: fonts.body,
      fontSize: pt(tiny),
      fontWeight: 600,
      letterSpacing: "0.08em",
      textTransform: "uppercase",
      color: colors.mutedText,
      margin: `0 0 ${pt(tiny * 0.5)} 0`,
    },
    panelBody: {
      margin: "0",
      fontSize: pt(small),
      lineHeight: String(fonts.lineHeight),
      color: colors.text,
      whiteSpace: "pre-line",
    },
    detailKey: {
      fontSize: pt(small),
      color: colors.mutedText,
      padding: `${pt(tiny * 0.25)} ${pt(base * 0.6)} ${pt(tiny * 0.25)} 0`,
      textAlign: "left",
      verticalAlign: "top",
      whiteSpace: "nowrap",
    },
    detailValue: {
      fontSize: pt(small),
      color: colors.text,
      fontWeight: 600,
      padding: `${pt(tiny * 0.25)} 0`,
      textAlign: "left",
      verticalAlign: "top",
      ...TABULAR_NUMS,
    },
    signatureLine: {
      borderBottom: `0.75pt solid ${colors.text}`,
      height: pt(base * 2.6),
    },
    signatureCaption: {
      fontSize: pt(tiny),
      color: colors.mutedText,
      paddingTop: pt(tiny * 0.4),
    },
    footer: {
      fontSize: pt(tiny),
      lineHeight: String(fonts.lineHeight),
      color: colors.mutedText,
      textAlign: "center",
      margin: "0",
      whiteSpace: "pre-line",
    },
    footerStrong: {
      fontSize: pt(small),
      lineHeight: String(fonts.lineHeight),
      color: colors.text,
      textAlign: "center",
      margin: "0",
    },
    watermark: {
      position: "absolute",
      top: "40%",
      left: "0",
      right: "0",
      textAlign: "center",
      fontFamily: fonts.heading,
      fontSize: pt(fonts.headingSizePt * 4),
      fontWeight: 700,
      letterSpacing: "0.12em",
      color: colors.secondary,
      opacity: 0.65,
      transform: "rotate(-24deg)",
      pointerEvents: "none",
    },
    spacer: (points: number) => ({
      height: pt(points),
      fontSize: "0",
      lineHeight: "0",
    }),
  };

  /*
   * Gallery templates. classic/modern/compact never enter this switch, so their
   * bytes stay exactly as built above. Each case mutates a handful of keys on
   * the freshly-built object (safe — the literal minted new objects this call).
   * Colours come only from the theme; the one literal allowed is `#ffffff`, for
   * text sitting on a theme-coloured band.
   */
  const white = "#ffffff";
  switch (layout) {
    case "vintage": {
      // Serif ledger: every heading-font use turns serif, gridlines everywhere,
      // and the whole sheet sits inside a bordered box.
      const serif = 'Georgia, "Times New Roman", serif';
      styles.title.fontFamily = serif;
      styles.titleNumber.fontFamily = serif;
      styles.partyName.fontFamily = serif;
      styles.totalsGrandLabel.fontFamily = serif;
      styles.totalsGrandValue.fontFamily = serif;
      styles.sheet.border = `2pt solid ${colors.text}`;
      styles.sheet.padding = pt(base * 1.2);
      styles.itemsHeadCell.border = `0.75pt solid ${colors.border}`;
      styles.itemsCell.border = `0.75pt solid ${colors.border}`;
      styles.headerRow.borderBottom = `2pt solid ${colors.text}`;
      break;
    }
    case "genz": {
      // Full-width brand band with white title, bold and larger, rounder chrome.
      styles.headerRow.backgroundColor = colors.primary;
      styles.headerRow.padding = `${pt(base * 1.1)} ${pt(base)}`;
      styles.headerRow.paddingBottom = pt(base * 1.1);
      styles.title.color = white;
      styles.title.fontWeight = 700;
      styles.title.fontSize = pt(fonts.headingSizePt * 1.15);
      styles.titleNumber.color = white;
      styles.stamp.borderRadius = pt(base);
      styles.panel.borderRadius = pt(base);
      break;
    }
    case "legend": {
      // Heavy uppercase header and a bold, brand-filled grand total.
      styles.title.fontSize = pt(fonts.headingSizePt * 1.25);
      styles.title.fontWeight = 700;
      styles.title.letterSpacing = pt(fonts.headingSizePt * -0.03);
      styles.title.textTransform = "uppercase";
      styles.headerRow.borderBottom = `3pt solid ${colors.primary}`;
      styles.totalsGrandLabel.fontSize = pt(base * 1.2);
      styles.totalsGrandLabel.backgroundColor = colors.primary;
      styles.totalsGrandLabel.color = white;
      styles.totalsGrandValue.fontSize = pt(base * 1.5);
      styles.totalsGrandValue.backgroundColor = colors.primary;
      styles.totalsGrandValue.color = white;
      break;
    }
    case "service": {
      // Minimal: quiet header cells, hairlines only, a little more room
      // (extra cellPadding already applied via `paddingScale`).
      styles.itemsHeadCell.backgroundColor = "transparent";
      styles.itemsHeadCell.color = colors.mutedText;
      styles.itemsHeadCell.borderBottom = hairline;
      break;
    }
    default:
      break;
  }

  return styles;
}

/**
 * The page-level CSS each output needs *around* the shared tree.
 *
 * This is the only place the three modes differ, and it is deliberately limited
 * to page geometry and pagination — never to colour, type or spacing, all of
 * which come from the inline styles above and are therefore identical.
 */
export function pageCss(theme: RenderTheme, mode: "preview" | "email" | "print"): string {
  const { page } = theme;

  const shared = `
    html, body { margin: 0; padding: 0; }
    * { box-sizing: border-box; }
    img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
    table { border-collapse: collapse; }
    /* Repeating table headers across page breaks (§4.2 print-ready output). */
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
  `;

  if (mode === "print") {
    return `${shared}
    @page {
      size: ${page.size};
      margin: ${page.marginTopMm}mm ${page.marginRightMm}mm ${page.marginBottomMm}mm ${page.marginLeftMm}mm;
    }
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .bille-sheet { width: 100%; }
    .bille-avoid-break { page-break-inside: avoid; break-inside: avoid; }
    `;
  }

  if (mode === "email") {
    return `${shared}
    body { width: 100% !important; background-color: ${theme.colors.secondary}; }
    .bille-shell { width: 100%; }
    @media only screen and (max-width: 620px) {
      .bille-sheet { width: 100% !important; }
      .bille-stack { display: block !important; width: 100% !important; }
    }
    `;
  }

  const pageWidth = page.size === "Letter" ? "216mm" : "210mm";
  const pageHeight = page.size === "Letter" ? "279mm" : "297mm";

  return `${shared}
    html { background-color: ${theme.colors.secondary}; }
    body {
      width: ${pageWidth};
      min-height: ${pageHeight};
      margin: 0 auto;
      padding: ${page.marginTopMm}mm ${page.marginRightMm}mm ${page.marginBottomMm}mm ${page.marginLeftMm}mm;
      background-color: ${theme.colors.background};
    }
    .bille-sheet {
      width: 100%;
      min-height: calc(${pageHeight} - ${page.marginTopMm + page.marginBottomMm}mm);
      background-color: ${theme.colors.background};
    }
    @media only screen and (max-width: 760px) {
      body { width: 100%; min-height: 100vh; padding: 16px; }
      .bille-sheet { min-height: calc(100vh - 32px); }
    }
    @media print {
      body { background: none; padding: 0; }
      .bille-sheet { width: auto; min-height: 0; margin: 0; padding: 0; }
    }
  `;
}
