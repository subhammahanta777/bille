/**
 * Client-facing templates: document delivery (§4.2 "send") and the automatic
 * payment reminder (§5 "Client communication settings … automatic payment
 * reminders, including reminder timing and message content").
 *
 * The client reading these is not a user of the application. They want four
 * facts — who it is from, what it is for, how much, by when — above the fold,
 * and a way to pay. Everything else is subordinate to that.
 *
 * Money arrives as `Money` and is rendered through the money engine's own
 * `format()`. No template ever does arithmetic, and no amount is ever
 * interpolated as a raw number.
 */

import { format as formatMoney, type Money } from "@/lib/money/money";

import type {
  DocumentDeliveryData,
  EmailBrand,
  PaymentReminderData,
  RenderedEmail,
} from "../types";
import {
  button,
  detailTable,
  divider,
  esc,
  fallbackLink,
  finePrint,
  heading,
  panel,
  paragraph,
  quotedNote,
  renderLayout,
  renderTextLayout,
} from "./layout";

/** 14 Apr 2026, in UTC — the same face the documents themselves use. */
function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function amount(value: Money, locale: string): string {
  return formatMoney(value, locale);
}

/** Payment instructions, as a parchment panel with the newlines preserved. */
function instructionsPanel(text: string): string {
  return panel(
    `<p style="margin:0 0 4px;font-size:14px;line-height:1.29;letter-spacing:-0.224px;font-weight:600;color:#1d1d1f;">How to pay</p>` +
      `<p style="margin:0;font-size:17px;line-height:1.47;letter-spacing:-0.374px;color:#333333;">${esc(text).replace(
        /\r?\n/g,
        "<br>",
      )}</p>`,
  );
}

/* -------------------------------------------------------------------------- */

export function renderDocumentDelivery(
  brand: EmailBrand,
  data: DocumentDeliveryData,
): RenderedEmail {
  const locale = data.locale ?? "en-GB";
  const label = data.documentTypeLabel;
  const subject = `${label} ${data.documentNumber} from ${brand.businessName}`;
  const due = data.dueDate ? formatDate(data.dueDate) : null;
  const totalText = amount(data.total, locale);
  const dueText = amount(data.amountDue, locale);
  const settled = data.amountDue.amount === 0;

  const rows = [
    { label: `${label} number`, value: data.documentNumber },
    { label: "Issued", value: formatDate(data.issueDate) },
    ...(due ? [{ label: "Due", value: due }] : []),
    { label: "Total", value: totalText, numeric: true },
    ...(settled
      ? []
      : [{ label: "Amount due", value: dueText, numeric: true, strong: true }]),
  ];

  const html = renderLayout({
    brand,
    preheader: settled
      ? `${label} ${data.documentNumber} — ${totalText}, nothing outstanding.`
      : `${dueText} due${due ? ` by ${due}` : ""}.`,
    bodyHtml: [
      heading(`${label} ${data.documentNumber}`),
      paragraph(`Hi ${esc(data.clientName)},`),
      paragraph(
        settled
          ? `Here is ${esc(label.toLowerCase())} <strong>${esc(data.documentNumber)}</strong> from ${esc(
              brand.businessName,
            )}. Nothing is outstanding — this copy is for your records.`
          : `Here is ${esc(label.toLowerCase())} <strong>${esc(data.documentNumber)}</strong> from ${esc(
              brand.businessName,
            )} for <strong>${esc(dueText)}</strong>${due ? `, due by <strong>${esc(due)}</strong>` : ""}.`,
      ),
      data.message ? quotedNote(data.message) : "",
      detailTable(rows),
      data.viewUrl ? button(`View ${label.toLowerCase()}`, data.viewUrl) : "",
      data.viewUrl ? fallbackLink(data.viewUrl) : "",
      data.paymentInstructions && !settled ? instructionsPanel(data.paymentInstructions) : "",
      divider(),
      finePrint(
        `A PDF copy is attached where your mail client supports it. Reply to this message with any question about ${esc(
          data.documentNumber,
        )}.`,
      ),
    ]
      .filter(Boolean)
      .join("\n"),
  });

  const text = renderTextLayout({
    brand,
    lines: [
      `Hi ${data.clientName},`,
      "",
      settled
        ? `Here is ${label.toLowerCase()} ${data.documentNumber} from ${brand.businessName}. Nothing is outstanding — this copy is for your records.`
        : `Here is ${label.toLowerCase()} ${data.documentNumber} from ${brand.businessName} for ${dueText}${
            due ? `, due by ${due}` : ""
          }.`,
      ...(data.message ? ["", `"${data.message}"`] : []),
      "",
      ...rows.map((row) => `${row.label}: ${row.value}`),
      ...(data.viewUrl ? ["", `View ${label.toLowerCase()}:`, data.viewUrl] : []),
      ...(data.paymentInstructions && !settled
        ? ["", "How to pay:", data.paymentInstructions]
        : []),
      "",
      `Reply to this message with any question about ${data.documentNumber}.`,
    ],
  });

  return { subject, html, text };
}

/* -------------------------------------------------------------------------- */

export function renderPaymentReminder(
  brand: EmailBrand,
  data: PaymentReminderData,
): RenderedEmail {
  const locale = data.locale ?? "en-GB";
  const label = data.documentTypeLabel;
  const due = formatDate(data.dueDate);
  const dueText = amount(data.amountDue, locale);
  const overdue = data.daysOverdue > 0;
  const days = Math.abs(data.daysOverdue);
  const dayWord = days === 1 ? "day" : "days";

  /*
   * The tone moves with the timing, but never past firm. A reminder that reads
   * as an accusation costs more goodwill than the invoice is worth, and the
   * schedule in §5 sends these automatically — nobody proof-reads each one.
   */
  const subject = overdue
    ? `Overdue: ${label.toLowerCase()} ${data.documentNumber} — ${dueText}`
    : `Reminder: ${label.toLowerCase()} ${data.documentNumber} due ${due}`;

  const openingHtml = overdue
    ? `${esc(label)} <strong>${esc(data.documentNumber)}</strong> for <strong>${esc(
        dueText,
      )}</strong> was due on <strong>${esc(due)}</strong>, ${days} ${dayWord} ago, and is still showing as unpaid on our side.`
    : data.daysOverdue === 0
      ? `A gentle reminder that ${esc(label.toLowerCase())} <strong>${esc(
          data.documentNumber,
        )}</strong> for <strong>${esc(dueText)}</strong> is due <strong>today</strong>.`
      : `A gentle reminder that ${esc(label.toLowerCase())} <strong>${esc(
          data.documentNumber,
        )}</strong> for <strong>${esc(dueText)}</strong> falls due on <strong>${esc(
          due,
        )}</strong>, ${days} ${dayWord} from now.`;

  const openingText = overdue
    ? `${label} ${data.documentNumber} for ${dueText} was due on ${due}, ${days} ${dayWord} ago, and is still showing as unpaid on our side.`
    : data.daysOverdue === 0
      ? `A gentle reminder that ${label.toLowerCase()} ${data.documentNumber} for ${dueText} is due today.`
      : `A gentle reminder that ${label.toLowerCase()} ${data.documentNumber} for ${dueText} falls due on ${due}, ${days} ${dayWord} from now.`;

  const rows = [
    { label: `${label} number`, value: data.documentNumber },
    { label: "Due", value: due },
    { label: "Amount due", value: dueText, numeric: true, strong: true },
  ];

  const html = renderLayout({
    brand,
    preheader: overdue ? `${dueText} outstanding since ${due}.` : `${dueText} due ${due}.`,
    bodyHtml: [
      heading(overdue ? "Payment overdue" : "Payment reminder"),
      paragraph(`Hi ${esc(data.clientName)},`),
      paragraph(openingHtml),
      data.message ? quotedNote(data.message) : "",
      detailTable(rows),
      data.viewUrl ? button(`View ${label.toLowerCase()}`, data.viewUrl) : "",
      data.viewUrl ? fallbackLink(data.viewUrl) : "",
      data.paymentInstructions ? instructionsPanel(data.paymentInstructions) : "",
      divider(),
      finePrint(
        "If payment is already on its way, thank you — please ignore this reminder. If something is holding it up, reply and we will sort it out.",
      ),
    ]
      .filter(Boolean)
      .join("\n"),
  });

  const text = renderTextLayout({
    brand,
    lines: [
      `Hi ${data.clientName},`,
      "",
      openingText,
      ...(data.message ? ["", `"${data.message}"`] : []),
      "",
      ...rows.map((row) => `${row.label}: ${row.value}`),
      ...(data.viewUrl ? ["", `View ${label.toLowerCase()}:`, data.viewUrl] : []),
      ...(data.paymentInstructions ? ["", "How to pay:", data.paymentInstructions] : []),
      "",
      "If payment is already on its way, thank you — please ignore this reminder.",
      "If something is holding it up, reply and we will sort it out.",
    ],
  });

  return { subject, html, text };
}
