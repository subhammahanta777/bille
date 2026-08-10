/**
 * Owner-facing notice for §4.3's automatic generation: a recurring schedule
 * has drafted a new invoice.
 *
 * Recurring definitions draft their invoices in a background worker tick with
 * nobody watching the screen (see `src/lib/recurring/actions.ts`), so without
 * this the draft sits unseen until someone happens to open the recurring list.
 * It shares the account-lifecycle spine — one thing happened, one action to
 * take, that action repeated as a copyable URL — because like those it is a
 * system-to-owner message, not a client-facing one: the button points at the
 * owner's own authenticated document view, never a public payment link.
 */

import type { EmailBrand, RecurringGeneratedData, RenderedEmail } from "../types";
import {
  button,
  esc,
  fallbackLink,
  finePrint,
  greeting,
  heading,
  paragraph,
  renderLayout,
  renderTextLayout,
} from "./layout";

const SUBJECT = "A new invoice is ready to review";

export function renderRecurringGenerated(
  brand: EmailBrand,
  data: RecurringGeneratedData,
): RenderedEmail {
  // A draft carries no number yet; an already-numbered invoice names itself.
  const what = data.documentNumber ? `invoice ${data.documentNumber}` : "a new invoice";

  const html = renderLayout({
    brand,
    preheader: `Your ${esc(data.scheduleName)} schedule drafted ${esc(what)} for ${esc(data.clientName)}.`,
    bodyHtml: [
      heading(SUBJECT),
      paragraph(esc(greeting(data.name))),
      paragraph(
        `Your <strong>${esc(data.scheduleName)}</strong> schedule drafted ${esc(
          what,
        )} for <strong>${esc(data.clientName)}</strong>. Review and send it when you're ready.`,
      ),
      button("Review the invoice", data.viewUrl),
      fallbackLink(data.viewUrl),
      finePrint(
        "Generated automatically from your recurring schedule. Nothing has been sent to your client — it stays a draft until you send it.",
      ),
    ].join("\n"),
  });

  const text = renderTextLayout({
    brand,
    lines: [
      greeting(data.name),
      "",
      `Your "${data.scheduleName}" schedule drafted ${what} for ${data.clientName}. Review and send it when you're ready.`,
      "",
      "Review the invoice:",
      data.viewUrl,
      "",
      "Generated automatically from your recurring schedule.",
      "Nothing has been sent to your client — it stays a draft until you send it.",
    ],
  });

  return { subject: SUBJECT, html, text };
}
