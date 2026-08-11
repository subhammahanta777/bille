/**
 * The document. One tree, three outputs (§5.1.3).
 *
 * This file is the whole of "what a branded document looks like". The preview,
 * the email and the PDF each render *this* component with the same model; the
 * only thing that differs between them is the page chrome wrapped around it in
 * `./render.tsx`. If a change belongs on a document, it belongs here — putting
 * it in the PDF path or the email path is how the three drift apart.
 *
 * Three constraints shape everything below.
 *
 * **Table layout everywhere.** Not because the preview needs it, but because
 * the email does, and a second layout for the email is a second document.
 * `<table>` is the one box model Outlook, Gmail, Chromium's print pipeline and
 * a browser all agree on, so it is the one this uses.
 *
 * **Inline styles from the theme.** Every style comes from
 * `buildDocumentStyles(theme)` — see `./styles.ts`. No class carries appearance
 * (the two class names present are page-geometry hooks, not styling), so
 * nothing depends on a stylesheet arriving.
 *
 * **Numbers are already formatted or are `Money`.** Amounts render through
 * `./format.ts`, which renders through `src/lib/money`. No component does
 * arithmetic; the money engine did it before the view was built.
 */

import * as React from "react";

import {
  compactLines,
  formatDocumentDate,
  formatMoney,
  formatPercent,
  formatQuantity,
  formatUnitPrice,
  hasRate,
} from "./format";
import { buildDocumentStyles, type DocumentStyles } from "./styles";
import { documentTitle } from "./theme";
import type {
  DocumentRenderModel,
  RenderClient,
  RenderMode,
  RenderOptions,
  RenderTheme,
  DocumentView,
} from "./types";

/* -------------------------------------------------------------------------- */
/* Column model                                                               */
/* -------------------------------------------------------------------------- */

type ColumnKey =
  | "position"
  | "description"
  | "quantity"
  | "unit"
  | "unitPrice"
  | "discount"
  | "tax"
  | "total";

interface Column {
  key: ColumnKey;
  label: string;
  align: "left" | "right";
  /** Percentage of the table width. Description takes what is left. */
  width: number;
}

/**
 * The line-item columns this theme asks for (§5.1.2 field visibility).
 *
 * Widths are computed rather than fixed so hiding the discount column widens
 * the description instead of leaving a gap — the layout stays balanced under
 * every combination of flags.
 */
export function itemColumns(theme: RenderTheme): Column[] {
  const { show, labels } = theme;
  const optional: Column[] = [];

  if (show.lineNumbers) {
    optional.push({ key: "position", label: labels.lineNumber, align: "left", width: 4 });
  }
  if (show.quantityColumn) {
    optional.push({ key: "quantity", label: labels.quantity, align: "right", width: 8 });
  }
  if (show.unitColumn) {
    optional.push({ key: "unit", label: labels.unit, align: "left", width: 8 });
  }
  optional.push({ key: "unitPrice", label: labels.unitPrice, align: "right", width: 14 });
  if (show.discountColumn) {
    optional.push({ key: "discount", label: labels.discount, align: "right", width: 8 });
  }
  if (show.taxColumn) {
    optional.push({ key: "tax", label: labels.taxRate, align: "right", width: 8 });
  }
  optional.push({ key: "total", label: labels.lineTotal, align: "right", width: 14 });

  const used = optional.reduce((total, column) => total + column.width, 0);
  const description: Column = {
    key: "description",
    label: labels.description,
    align: "left",
    width: Math.max(20, 100 - used),
  };

  // Position, if present, sits before the description; everything else after.
  const leading = optional.filter((column) => column.key === "position");
  const trailing = optional.filter((column) => column.key !== "position");
  return [...leading, description, ...trailing];
}

/* -------------------------------------------------------------------------- */
/* Small building blocks                                                      */
/* -------------------------------------------------------------------------- */

interface BlockProps {
  styles: DocumentStyles;
}

function Spacer({ styles, height }: BlockProps & { height: number }) {
  return (
    <tr>
      <td style={styles.spacer(height)} aria-hidden>
        &nbsp;
      </td>
    </tr>
  );
}

function Lines({ styles, values }: BlockProps & { values: readonly string[] }) {
  return (
    <>
      {values.map((value, index) => (
        <p key={`${index}-${value}`} style={styles.partyLine}>
          {value}
        </p>
      ))}
    </>
  );
}

/** `label: value` pairs — bank details, tax identifiers. */
function DetailRows({
  styles,
  rows,
}: BlockProps & { rows: readonly { label: string; value: string }[] }) {
  if (rows.length === 0) return null;
  return (
    <table role="presentation" cellPadding={0} cellSpacing={0} border={0} style={{ width: "100%" }}>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label}>
            <th scope="row" style={styles.detailKey}>
              {row.label}
            </th>
            <td style={styles.detailValue}>{row.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* -------------------------------------------------------------------------- */
/* Header                                                                     */
/* -------------------------------------------------------------------------- */

function Logo({
  view,
  theme,
  styles,
  mode,
}: {
  view: DocumentView;
  theme: RenderTheme;
  styles: DocumentStyles;
  mode: RenderMode;
}) {
  const logo = view.logo;
  if (!logo || !theme.show.logo) return null;

  // Email clients that block `data:` images get the caller's alternative.
  const src = mode === "email" ? (logo.emailSrc ?? logo.src) : logo.src;

  return (
    // eslint-disable-next-line @next/next/no-img-element -- rendered to a static
    // HTML string for email and Chromium's print pipeline; next/image needs a
    // running Next runtime and emits a srcset no PDF or email client can use.
    <img
      src={src}
      alt={logo.alt}
      width={Math.round(theme.logo.widthPt)}
      style={styles.logoImage}
    />
  );
}

function TitleBlock({
  view,
  theme,
  styles,
  align,
}: {
  view: DocumentView;
  theme: RenderTheme;
  styles: DocumentStyles;
  align: "left" | "right" | "center";
}) {
  const title = documentTitle(theme, view.documentType);
  const stamp = statusStamp(view);

  return (
    <div style={{ textAlign: align }}>
      <h1 style={styles.title}>{title}</h1>
      {view.number ? <p style={styles.titleNumber}>{view.number}</p> : null}
      {stamp ? (
        <p style={{ margin: "0", paddingTop: "4pt" }}>
          <span style={styles.stamp}>{stamp}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Draft and settled states are worth stamping; the rest speak for themselves. */
function statusStamp(view: DocumentView): string | null {
  switch (view.status) {
    case "draft":
      return "Draft";
    case "paid":
      return "Paid";
    case "overdue":
      return "Overdue";
    case "cancelled":
      return "Cancelled";
    case "accepted":
      return "Accepted";
    case "declined":
      return "Declined";
    default:
      return null;
  }
}

function Header({
  view,
  theme,
  styles,
  mode,
}: {
  view: DocumentView;
  theme: RenderTheme;
  styles: DocumentStyles;
  mode: RenderMode;
}) {
  const placement = theme.logo.placement;
  const hasLogo = Boolean(view.logo) && theme.show.logo;

  if (hasLogo && placement === "header_center") {
    return (
      <tr>
        <td style={styles.headerRow}>
          <div style={{ textAlign: "center", paddingBottom: "8pt" }}>
            <span style={{ display: "inline-block" }}>
              <Logo view={view} theme={theme} styles={styles} mode={mode} />
            </span>
          </div>
          <TitleBlock view={view} theme={theme} styles={styles} align="center" />
        </td>
      </tr>
    );
  }

  const logoFirst = !hasLogo || placement !== "header_right";

  return (
    <tr>
      <td style={styles.headerRow}>
        <table
          role="presentation"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          style={{ width: "100%" }}
        >
          <tbody>
            <tr>
              <td style={{ verticalAlign: "top", width: "50%" }}>
                {logoFirst ? (
                  hasLogo ? (
                    <Logo view={view} theme={theme} styles={styles} mode={mode} />
                  ) : (
                    <TitleBlock view={view} theme={theme} styles={styles} align="left" />
                  )
                ) : (
                  <TitleBlock view={view} theme={theme} styles={styles} align="left" />
                )}
              </td>
              <td style={{ verticalAlign: "top", width: "50%", textAlign: "right" }} align="right">
                {logoFirst ? (
                  hasLogo ? (
                    <TitleBlock view={view} theme={theme} styles={styles} align="right" />
                  ) : null
                ) : (
                  <span style={{ display: "inline-block" }}>
                    <Logo view={view} theme={theme} styles={styles} mode={mode} />
                  </span>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
}

/* -------------------------------------------------------------------------- */
/* Parties and meta                                                           */
/* -------------------------------------------------------------------------- */

function clientLines(client: RenderClient, theme: RenderTheme): string[] {
  return compactLines([
    client.contactPerson,
    ...client.addressLines,
    client.email,
    client.phone,
    theme.show.clientTaxNumber && client.taxNumber
      ? `${theme.labels.taxNumber}: ${client.taxNumber}`
      : null,
    theme.show.clientTaxNumber && client.registrationNumber
      ? `${theme.labels.registrationNumber}: ${client.registrationNumber}`
      : null,
  ]);
}

function Parties({
  view,
  theme,
  styles,
}: {
  view: DocumentView;
  theme: RenderTheme;
  styles: DocumentStyles;
}) {
  const business = view.business;
  const businessLines = compactLines([
    business.legalName && business.legalName !== business.name ? business.legalName : null,
    ...business.addressLines,
    business.email,
    business.phone,
    business.website,
    business.taxNumber ? `${theme.labels.taxNumber}: ${business.taxNumber}` : null,
    business.registrationNumber
      ? `${theme.labels.registrationNumber}: ${business.registrationNumber}`
      : null,
    business.additionalTaxIdentifier,
  ]);

  return (
    <tr>
      <td>
        <table
          role="presentation"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          style={{ width: "100%" }}
          className="bille-stack"
        >
          <tbody>
            <tr>
              <td style={{ ...styles.partyCell, width: "50%" }}>
                <p style={styles.sectionLabel}>{theme.labels.from}</p>
                <p style={styles.partyName}>{business.name}</p>
                <Lines styles={styles} values={businessLines} />
              </td>
              <td style={{ ...styles.partyCell, width: "50%", paddingRight: "0" }}>
                <p style={styles.sectionLabel}>{theme.labels.billedTo}</p>
                {view.client ? (
                  <>
                    <p style={styles.partyName}>{view.client.companyName}</p>
                    <Lines styles={styles} values={clientLines(view.client, theme)} />
                  </>
                ) : (
                  <p style={styles.partyLine}>—</p>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
}

function MetaStrip({
  view,
  theme,
  styles,
}: {
  view: DocumentView;
  theme: RenderTheme;
  styles: DocumentStyles;
}) {
  const entries: { label: string; value: string }[] = [];

  if (view.number) entries.push({ label: theme.labels.number, value: view.number });
  if (view.issueDate) {
    entries.push({
      label: theme.labels.issueDate,
      value: formatDocumentDate(view.issueDate, view.locale),
    });
  }
  if (theme.show.deliveryDate && view.deliveryDate) {
    entries.push({
      label: theme.labels.deliveryDate,
      value: formatDocumentDate(view.deliveryDate, view.locale),
    });
  }
  if (theme.show.dueDate && view.dueDate) {
    entries.push({
      label: theme.labels.dueDate,
      value: formatDocumentDate(view.dueDate, view.locale),
    });
  }
  if (view.reference) entries.push({ label: theme.labels.reference, value: view.reference });

  if (entries.length === 0) return null;

  return (
    <tr>
      <td
        style={{
          borderTop: `0.75pt solid ${theme.colors.border}`,
          borderBottom: `0.75pt solid ${theme.colors.border}`,
          padding: "8pt 0",
        }}
      >
        <table
          role="presentation"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          style={{ width: "100%" }}
          className="bille-stack"
        >
          <tbody>
            <tr>
              {entries.map((entry) => (
                <td
                  key={entry.label}
                  style={{
                    verticalAlign: "top",
                    paddingRight: "12pt",
                    width: `${Math.floor(100 / entries.length)}%`,
                  }}
                >
                  <p style={styles.sectionLabel}>{entry.label}</p>
                  <p style={{ ...styles.partyLine, fontWeight: 600, ...{} }}>{entry.value}</p>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
}

/* -------------------------------------------------------------------------- */
/* Line items                                                                 */
/* -------------------------------------------------------------------------- */

function LineItems({
  view,
  theme,
  styles,
}: {
  view: DocumentView;
  theme: RenderTheme;
  styles: DocumentStyles;
}) {
  const columns = itemColumns(theme);

  const cellValue = (
    column: Column,
    line: DocumentView["lines"][number],
  ): React.ReactNode => {
    switch (column.key) {
      case "position":
        return String(line.position);
      case "description":
        return <span style={styles.itemsDescription}>{line.description}</span>;
      case "quantity":
        return formatQuantity(line.quantity, view.locale);
      case "unit":
        return line.unit ?? "";
      case "unitPrice":
        return formatUnitPrice(line.unitPrice, view.currency, view.locale);
      case "discount":
        return hasRate(line.discountPercent)
          ? formatPercent(line.discountPercent, view.locale)
          : "—";
      case "tax":
        return formatPercent(line.taxRatePercent, view.locale);
      case "total":
        return formatMoney(line.total, view.locale);
      default:
        return null;
    }
  };

  return (
    <tr>
      <td>
        {/*
         * `thead` repeats on every page in Chromium's print pipeline because
         * `pageCss` sets `display: table-header-group` — a multi-page invoice
         * keeps its column headings, which is the whole point of §4.2's
         * "print-ready" requirement.
         */}
        <table
          role="presentation"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          style={styles.itemsTable}
        >
          <colgroup>
            {columns.map((column) => (
              <col key={column.key} style={{ width: `${column.width}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  align={column.align}
                  style={{ ...styles.itemsHeadCell, textAlign: column.align }}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.lines.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  style={{ ...styles.itemsCell, color: theme.colors.mutedText }}
                >
                  —
                </td>
              </tr>
            ) : (
              view.lines.map((line) => (
                <tr key={line.id} className="bille-avoid-break">
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      align={column.align}
                      style={{
                        ...styles.itemsCell,
                        ...(column.align === "right" ? styles.numeric : {}),
                      }}
                    >
                      {cellValue(column, line)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </td>
    </tr>
  );
}

/* -------------------------------------------------------------------------- */
/* Totals                                                                     */
/* -------------------------------------------------------------------------- */

function Totals({
  view,
  theme,
  styles,
}: {
  view: DocumentView;
  theme: RenderTheme;
  styles: DocumentStyles;
}) {
  const { totals, locale } = view;
  const rows: { label: string; value: string; key: string }[] = [];

  rows.push({
    key: "subtotal",
    label: theme.labels.subtotal,
    value: formatMoney(totals.subtotal, locale),
  });

  if (totals.discountTotal.amount !== 0) {
    rows.push({
      key: "discount",
      label: theme.labels.discountTotal,
      value: formatMoney(totals.discountTotal, locale),
    });
    rows.push({
      key: "net",
      label: theme.labels.net,
      value: formatMoney(totals.netTotal, locale),
    });
  }

  /*
   * The per-rate breakdown (§4.2). `calculateDocumentTotals` taxes each rate
   * group once, and this prints that arithmetic rather than re-deriving it, so
   * the rows on the page always sum to the tax total on the page.
   */
  if (theme.show.taxBreakdown && totals.taxBreakdown.length > 0) {
    for (const row of totals.taxBreakdown) {
      rows.push({
        key: `tax-${row.ratePercent}`,
        label: `${theme.labels.tax} ${formatPercent(row.ratePercent, locale)} · ${formatMoney(row.net, locale)}`,
        value: formatMoney(row.tax, locale),
      });
    }
  } else if (totals.taxTotal.amount !== 0) {
    rows.push({
      key: "tax",
      label: theme.labels.tax,
      value: formatMoney(totals.taxTotal, locale),
    });
  }

  const afterTotal: { label: string; value: string; key: string }[] = [];

  if (theme.show.depositRow && totals.deposit && totals.deposit.amount !== 0) {
    const suffix = totals.depositPercent
      ? ` (${formatPercent(totals.depositPercent, locale)})`
      : "";
    afterTotal.push({
      key: "deposit",
      label: `${theme.labels.deposit}${suffix}`,
      value: formatMoney(totals.deposit, locale),
    });
    afterTotal.push({
      key: "balance-after-deposit",
      label: theme.labels.balanceAfterDeposit,
      value: formatMoney(totals.balanceAfterDeposit, locale),
    });
  }

  if (totals.amountPaid.amount !== 0) {
    afterTotal.push({
      key: "paid",
      label: theme.labels.amountPaid,
      value: formatMoney(totals.amountPaid, locale),
    });
    afterTotal.push({
      key: "balance-due",
      label: theme.labels.balanceDue,
      value: formatMoney(totals.balanceDue, locale),
    });
  }

  return (
    <tr>
      <td>
        <table
          role="presentation"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          style={{ width: "100%" }}
          className="bille-stack"
        >
          <tbody>
            <tr>
              <td style={{ width: "50%" }} aria-hidden />
              <td style={{ width: "50%", verticalAlign: "top" }}>
                <table
                  role="presentation"
                  cellPadding={0}
                  cellSpacing={0}
                  border={0}
                  style={{ width: "100%" }}
                  className="bille-avoid-break"
                >
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.key}>
                        <th scope="row" style={styles.totalsLabel}>
                          {row.label}
                        </th>
                        <td align="right" style={styles.totalsValue}>
                          {row.value}
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <th scope="row" style={styles.totalsGrandLabel}>
                        {theme.labels.total}
                      </th>
                      <td align="right" style={styles.totalsGrandValue}>
                        {formatMoney(totals.total, locale)}
                      </td>
                    </tr>
                    {afterTotal.map((row) => (
                      <tr key={row.key}>
                        <th scope="row" style={styles.totalsLabel}>
                          {row.label}
                        </th>
                        <td align="right" style={styles.totalsValue}>
                          {row.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
}

/* -------------------------------------------------------------------------- */
/* Notes, payment instructions, signature                                     */
/* -------------------------------------------------------------------------- */

function Panels({
  view,
  theme,
  styles,
}: {
  view: DocumentView;
  theme: RenderTheme;
  styles: DocumentStyles;
}) {
  const showNotes = theme.show.notes && Boolean(view.notes?.trim());
  const instructions = view.paymentInstructions?.trim() ?? "";
  const showInstructions = theme.show.paymentInstructions && instructions !== "";

  const bankRows = theme.show.bankDetails && view.bank
    ? compactPairs([
        [theme.labels.accountName, view.bank.accountName],
        [theme.labels.bankName, view.bank.bankName],
        [theme.labels.accountNumber, view.bank.accountNumber],
        [theme.labels.sortCode, view.bank.sortCode],
        [theme.labels.iban, view.bank.iban],
        [theme.labels.bic, view.bank.bic],
      ])
    : [];

  const showPaymentPanel = showInstructions || bankRows.length > 0 || view.paymentMethods.length > 0;
  if (!showNotes && !showPaymentPanel) return null;

  return (
    <tr>
      <td>
        <table
          role="presentation"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          style={{ width: "100%" }}
          className="bille-stack"
        >
          <tbody>
            <tr>
              {showNotes ? (
                <td
                  style={{
                    ...styles.panel,
                    width: showPaymentPanel ? "48%" : "100%",
                  }}
                  className="bille-avoid-break"
                >
                  <p style={styles.panelTitle}>{theme.labels.notes}</p>
                  <p style={styles.panelBody}>{view.notes}</p>
                </td>
              ) : null}
              {showNotes && showPaymentPanel ? (
                <td style={{ width: "4%" }} aria-hidden />
              ) : null}
              {showPaymentPanel ? (
                <td
                  style={{ ...styles.panel, width: showNotes ? "48%" : "100%" }}
                  className="bille-avoid-break"
                >
                  <p style={styles.panelTitle}>{theme.labels.paymentInstructions}</p>
                  {showInstructions ? <p style={styles.panelBody}>{instructions}</p> : null}
                  {bankRows.length > 0 ? (
                    <div style={{ paddingTop: showInstructions ? "6pt" : "0" }}>
                      <DetailRows styles={styles} rows={bankRows} />
                    </div>
                  ) : null}
                  {view.paymentMethods.length > 0 ? (
                    <p style={{ ...styles.panelBody, paddingTop: "6pt" }}>
                      {`${theme.labels.paymentMethods}: ${view.paymentMethods.join(", ")}`}
                    </p>
                  ) : null}
                </td>
              ) : null}
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
}

function compactPairs(
  pairs: readonly (readonly [string, string | null | undefined])[],
): { label: string; value: string }[] {
  return pairs
    .filter(([, value]) => Boolean(value?.trim()))
    .map(([label, value]) => ({ label, value: (value ?? "").trim() }));
}

function SignatureBlock({
  view,
  theme,
  styles,
}: {
  view: DocumentView;
  theme: RenderTheme;
  styles: DocumentStyles;
}) {
  if (!theme.show.signatureBlock) return null;

  const name = view.signature?.name?.trim() ?? "";
  const role = view.signature?.role?.trim() ?? "";

  return (
    <tr>
      <td className="bille-avoid-break">
        <table
          role="presentation"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          style={{ width: "100%" }}
          className="bille-stack"
        >
          <tbody>
            <tr>
              <td style={{ width: "55%", verticalAlign: "bottom", paddingRight: "16pt" }}>
                <p style={styles.sectionLabel}>{theme.labels.signature}</p>
                <div style={styles.signatureLine} />
                <p style={styles.signatureCaption}>
                  {name === ""
                    ? theme.labels.signatureName
                    : `${theme.labels.signatureName}: ${name}${role === "" ? "" : ` · ${role}`}`}
                </p>
              </td>
              <td style={{ width: "45%", verticalAlign: "bottom" }}>
                <p style={styles.sectionLabel}>{theme.labels.signatureDate}</p>
                <div style={styles.signatureLine} />
                <p style={styles.signatureCaption}>{theme.labels.signatureDate}</p>
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
}

function Footer({
  view,
  theme,
  styles,
}: {
  view: DocumentView;
  theme: RenderTheme;
  styles: DocumentStyles;
}) {
  // A document-level footer overrides the theme's, exactly as the schema's
  // "null means inherit" convention implies.
  const primary = view.footerText?.trim() || theme.footer.text || null;
  const lines = compactLines([
    theme.footer.paymentTerms,
    primary,
    view.taxNote,
    theme.footer.legalDisclaimer,
  ]);

  if (!theme.footer.thankYou && lines.length === 0) return null;

  return (
    <tr>
      <td
        style={{
          borderTop: `0.75pt solid ${theme.colors.border}`,
          paddingTop: "10pt",
        }}
      >
        {theme.footer.thankYou ? (
          <p style={{ ...styles.footerStrong, paddingBottom: lines.length > 0 ? "4pt" : "0" }}>
            {theme.footer.thankYou}
          </p>
        ) : null}
        {lines.map((line, index) => (
          <p key={`${index}-${line.slice(0, 12)}`} style={styles.footer}>
            {line}
          </p>
        ))}
      </td>
    </tr>
  );
}

/* -------------------------------------------------------------------------- */
/* The document                                                               */
/* -------------------------------------------------------------------------- */

export interface DocumentSheetProps {
  model: DocumentRenderModel;
  mode: RenderMode;
  options?: RenderOptions;
}

/**
 * The whole document, as one table. Rendered identically by all three outputs;
 * `mode` only reaches the logo (which may need a different `src` in an email)
 * and never touches a colour, a label or a number.
 */
export function DocumentSheet({ model, mode, options }: DocumentSheetProps) {
  const { view, theme } = model;
  const styles = buildDocumentStyles(theme);
  // Compact template packs the sections closer; classic/modern keep the 1.4 gap
  // (classic stays byte-identical, so existing documents are untouched).
  const gap = theme.fonts.baseSizePt * (theme.layoutTemplateKey === "compact" ? 0.9 : 1.4);

  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      className="bille-sheet"
      style={styles.sheet}
    >
      <tbody>
        <Header view={view} theme={theme} styles={styles} mode={mode} />
        <MetaStrip view={view} theme={theme} styles={styles} />
        <Spacer styles={styles} height={gap} />
        <Parties view={view} theme={theme} styles={styles} />
        <LineItems view={view} theme={theme} styles={styles} />
        <Spacer styles={styles} height={gap * 0.6} />
        <Totals view={view} theme={theme} styles={styles} />
        <Spacer styles={styles} height={gap} />
        <Panels view={view} theme={theme} styles={styles} />
        {theme.show.signatureBlock ? <Spacer styles={styles} height={gap * 1.4} /> : null}
        <SignatureBlock view={view} theme={theme} styles={styles} />
        <Spacer styles={styles} height={gap} />
        <Footer view={view} theme={theme} styles={styles} />
        {options?.watermark ? (
          <tr>
            <td style={{ position: "relative", height: "0", padding: "0" }}>
              <div style={styles.watermark}>{options.watermark}</div>
            </td>
          </tr>
        ) : null}
      </tbody>
    </table>
  );
}
