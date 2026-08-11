/**
 * The render model for a document that has no account behind it yet — the
 * signed-out visitor's draft on `/`.
 *
 * `./view.ts`'s no-database sibling, and deliberately a separate module rather
 * than another export there: that file opens with `import "server-only"`, and
 * the landing builder needs this on the client to draw the sheet beside the
 * form. Pure zod-validated input in, {@link DocumentRenderModel} out — same
 * theme resolver, same money engine, same builders' shape as the authenticated
 * path, so what a guest sees before signing up is what their claimed invoice
 * prints afterwards.
 *
 * The one thing it cannot share is `view.ts`'s builders themselves: a
 * {@link GuestDraft} carries flat typed fields, not a `settings` row and a
 * `clients` row, and there is nothing to gain from inventing fake rows to feed
 * them. `compactLines` is shared, because a blank address row is the exact
 * defect it exists to prevent.
 */

import { GUEST_DOCUMENT_TYPE, type GuestDraft } from "@/lib/landing/draft";
import { guestThemePreset } from "@/lib/landing/themes";
import { add, zero } from "@/lib/money/money";
import { calculateDocumentTotals } from "@/lib/money/totals";

import { compactLines } from "./format";
import { resolveRenderTheme } from "./theme";
import type {
  DocumentRenderModel,
  RenderBusiness,
  RenderClient,
  RenderLogo,
  RenderTheme,
} from "./types";

export interface GuestRenderModelOptions {
  /** The number the claimed invoice was allocated, once there is one. */
  number?: string | null;
}

function buildBusiness(business: GuestDraft["business"]): RenderBusiness {
  return {
    name: business.name,
    // A marketing page asks for the few details that fit on one screen; the
    // rest are settings fields the account gets after signing up.
    legalName: null,
    email: business.email || null,
    phone: business.phone || null,
    website: null,
    addressLines: compactLines([
      business.addressLine1,
      business.addressLine2,
      business.city,
      business.postalCode,
      business.country,
    ]),
    taxNumber: business.taxNumber || null,
    registrationNumber: null,
    additionalTaxIdentifier: null,
  };
}

/**
 * `null` until the visitor names who the invoice is for. The sheet's "Billed
 * to" block is a heading plus an address; drawn from an empty draft it is a
 * labelled void, and the builder's own empty state says more.
 */
function buildClient(client: GuestDraft["client"]): RenderClient | null {
  if (client.companyName.trim() === "") return null;
  return {
    companyName: client.companyName,
    contactPerson: client.contactPerson || null,
    email: client.email || null,
    phone: null,
    addressLines: compactLines([
      client.addressLine1,
      client.addressLine2,
      client.city,
      client.postalCode,
      client.country,
    ]),
    taxNumber: client.taxNumber || null,
    registrationNumber: null,
  };
}

/**
 * The draft's logo is already a validated `data:` URI (`guestLogoSchema`), so
 * unlike `view.ts`'s builder there is no object store to read and nothing to
 * await. Placement and width still come off the *resolved* theme, so the sheet
 * the guest sees positions the logo exactly where the claimed document will.
 */
function buildLogo(draft: GuestDraft, themeLogo: RenderTheme["logo"]): RenderLogo | null {
  if (!draft.logo) return null;
  return {
    src: draft.logo,
    // No upload filename survives into the draft, and the alt text is what a
    // screen reader announces in the preview.
    alt: "Logo",
    placement: themeLogo.placement,
    widthPt: themeLogo.widthPt,
  };
}

/**
 * Everything the renderer needs for a draft that belongs to nobody.
 *
 * Totals come from `calculateDocumentTotals` — the same engine and the same
 * rounding order the authenticated editor and the save action use — so the
 * figure a visitor is quoted is the figure their claimed invoice stores. It
 * **throws** on input the money engine cannot parse (a half-typed "1."), which
 * is the caller's cue to keep showing the last good sheet: exactly what the
 * preview route's 204 is for.
 */
export function buildGuestRenderModel(
  draft: GuestDraft,
  options: GuestRenderModelOptions = {},
): DocumentRenderModel {
  const currency = draft.currency;
  const totals = calculateDocumentTotals({
    currency,
    lines: draft.lines.map((line) => ({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent || "0",
      taxRatePercent: line.taxRatePercent || "0",
    })),
  });

  // No brand asset row exists for a guest, so placement and width come from the
  // preset alone — the same values the claimed document will inherit when the
  // preset is written out as a real `themes` row.
  const theme = resolveRenderTheme(
    { ...guestThemePreset(draft.themeKey).row, layoutTemplateKey: draft.layoutTemplateKey },
    null,
  );

  return {
    theme,
    view: {
      id: "guest-preview",
      documentType: GUEST_DOCUMENT_TYPE,
      status: "draft",
      number: options.number ?? null,
      reference: draft.reference || null,
      issueDate: draft.issueDate,
      deliveryDate: null,
      dueDate: draft.dueDate || null,
      currency,
      locale: "en-GB",
      business: buildBusiness(draft.business),
      client: buildClient(draft.client),
      logo: buildLogo(draft, theme.logo),
      lines: draft.lines.map((line, index) => {
        const computed = totals.lines[index]!;
        return {
          id: `guest-${index}`,
          position: index + 1,
          description: line.description,
          quantity: line.quantity,
          unit: line.unit || null,
          unitPrice: line.unitPrice,
          discountPercent: line.discountPercent,
          taxRatePercent: line.taxRatePercent,
          gross: computed.gross,
          discount: computed.discount,
          net: computed.net,
          tax: computed.tax,
          total: add(computed.net, computed.tax),
        };
      }),
      totals: {
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        netTotal: totals.netTotal,
        taxBreakdown: totals.taxBreakdown,
        taxTotal: totals.taxTotal,
        total: totals.total,
        deposit: null,
        depositPercent: null,
        balanceAfterDeposit: totals.total,
        // Nothing anonymous has been paid against it, and there is nowhere to
        // record a payment until the draft is claimed.
        amountPaid: zero(currency),
        balanceDue: totals.total,
      },
      notes: draft.notes || null,
      footerText: null,
      paymentInstructions: null,
      bank: null,
      paymentMethods: [],
      taxNote: null,
      // Signing needs a named person; a guest has not told us who they are.
      signature: null,
    },
  };
}
