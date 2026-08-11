"use server";

/**
 * The claim: a signed-out visitor's draft becomes real rows.
 *
 * Everything the landing page collects is written here, once, in one
 * transaction — the client, the ticked catalogue lines, the theme, the logo,
 * the invoice and its lines. All of it or none of it, because the draft is
 * still sitting in the visitor's `localStorage` and a half-written claim would
 * leave them a broken invoice they cannot retry cleanly. A failed claim leaves
 * nothing behind, so pressing the button again is safe.
 *
 * Three rules the owner has already decided, restated here because they are
 * what most of the code below is for:
 *
 *  1. The claimed invoice gets a **real number** from the account's sequence,
 *     so the PDF the visitor downloads a second later says INV-26-001.
 *  2. The guest's theme and logo attach to **this document only**
 *     (`documents.theme_id` / `documents.brand_asset_id`). A returning user's
 *     account branding is never repainted by something typed on a marketing
 *     page.
 *  3. Business details are written into `settings` **only** for an account that
 *     has none and has never raised a document.
 *
 * Modelled on `saveDocumentAction`'s transaction body (`@/lib/documents/actions`)
 * rather than calling it: that action ends in `redirect()`, which throws, and
 * takes a `FormData` shaped for the editor.
 */

import { randomUUID } from "node:crypto";

import { refresh } from "next/cache";
import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import {
  brandAssets,
  clients,
  documentLineItems,
  documents,
  products,
  settings,
  themes,
  type NewTheme,
  type StoredTaxBreakdownRow,
} from "@/db/schema";
import { record as recordAudit } from "@/lib/audit/log";
import { can, requireUser } from "@/lib/auth";
import { consumeAttempt } from "@/lib/auth/rate-limit";
import { deleteBrandFile, writeBrandFile } from "@/lib/brand/storage";
import { validateBrandBytes, type ValidatedBrandUpload } from "@/lib/brand/validate";
import { allocateNumber } from "@/lib/documents/numbering";
import { totalsFor } from "@/lib/documents/schema";
import { todayIso } from "@/lib/documents/types";
import { GUEST_DOCUMENT_TYPE, guestDraftSchema } from "@/lib/landing/draft";
import { guestThemePreset } from "@/lib/landing/themes";
import { add, fromMajor, toMajorString } from "@/lib/money/money";
import type { ThemeRowLike } from "@/lib/render/theme";

export type ClaimResult =
  | {
      status: "ok";
      documentId: string;
      number: string | null;
      clientName: string;
      /**
       * Set when the invoice was saved but its logo was not, so the UI can say
       * where to add it again. Never a reason to fail the claim — see
       * {@link storeGuestLogo}.
       */
      logoWarning?: string;
    }
  | { status: "error"; message: string };

const LOGO_WARNING =
  "The invoice was saved, but its logo was not. Upload it again under Settings → Branding.";

const GENERIC_FAILURE =
  "That invoice could not be saved. Nothing was changed — your draft is still here, so try again.";

export async function claimGuestDraftAction(draft: unknown): Promise<ClaimResult> {
  const user = await requireUser();

  /*
   * An accountant is read-only by design (see the matrix in
   * `@/lib/auth/permissions`). Refusing here writes nothing and destroys
   * nothing: the draft stays in the browser, so signing in again as someone
   * who may raise documents still claims the same invoice.
   */
  if (!can(user, "create_document")) {
    return {
      status: "error",
      message:
        "This account cannot create documents, so nothing was saved. Sign in as the owner to claim this invoice.",
    };
  }

  // Five a minute per account: far more than a person claiming one invoice
  // needs, and a hard stop for a wedged client re-firing the action in a loop.
  const throttle = consumeAttempt("landing_claim", user.id, 5, 60_000);
  if (!throttle.allowed) {
    return {
      status: "error",
      message: `That has already been tried several times. Wait ${throttle.retryAfterSeconds} seconds and try again — the invoice is still here.`,
    };
  }

  // The browser validated this too; that was a courtesy that saved a round
  // trip. This is the copy that counts — the posted shape is a request body,
  // and a request body is hostile until it parses.
  const parsed = guestDraftSchema.safeParse(draft);
  if (!parsed.success) {
    return {
      status: "error",
      message:
        parsed.error.issues[0]?.message ??
        "That invoice could not be read. Check the figures and try again.",
    };
  }
  const input = parsed.data;

  // The document is issued below, and an issued document without a client is
  // the one thing `issueDocumentAction` refuses outright.
  const clientName = input.client.companyName.trim();
  if (clientName === "") {
    return { status: "error", message: "Say who this invoice is for before saving it." };
  }

  /*
   * IDEMPOTENCY. `claimId` is minted in the browser and travels with the draft,
   * and it is used verbatim as the `documents` primary key so that a refresh
   * mid-claim, or a double-fired action, cannot mint a second invoice.
   *
   * Which is exactly why the tenant check comes before the reuse: the id is
   * browser-supplied, so anyone can post any uuid. A row found at that id is
   * this caller's replay *only* when it belongs to their business. A row
   * belonging to someone else is neither returned (that would hand one tenant
   * another's invoice) nor written over (the insert would collide on the
   * primary key) — the claim quietly takes a fresh id instead.
   *
   * ponytail: read-then-insert, so two *simultaneous* claims of one draft can
   * both miss here and the loser fails on the primary key — it retries as a
   * replay and finds the winner's invoice. Move the check into the transaction
   * (`on conflict do nothing` + re-select) if that ever stops being rare.
   */
  const [claimed] = await db
    .select({
      businessId: documents.businessId,
      number: documents.number,
      clientName: clients.companyName,
    })
    .from(documents)
    .leftJoin(clients, eq(clients.id, documents.clientId))
    .where(eq(documents.id, input.claimId))
    .limit(1);

  if (claimed && claimed.businessId === user.businessId) {
    return {
      status: "ok",
      documentId: input.claimId,
      number: claimed.number,
      clientName: claimed.clientName ?? clientName,
    };
  }

  const documentId = claimed ? randomUUID() : input.claimId;

  let totals;
  try {
    totals = totalsFor({ currency: input.currency, lines: input.lines });
  } catch (error) {
    console.error("Guest draft could not be totalled", error);
    return {
      status: "error",
      message: "Those figures could not be totalled. Check the quantities and prices.",
    };
  }

  const taxBreakdown: StoredTaxBreakdownRow[] = totals.taxBreakdown.map((row) => ({
    ratePercent: row.ratePercent,
    netAmount: row.net.amount,
    taxAmount: row.tax.amount,
  }));

  /*
   * Only ticked lines join the catalogue, and a line with no description has no
   * name to file it under. The ids are minted here rather than read back from
   * `returning()`, so each document line can point at the catalogue row it
   * created without depending on the order a multi-row INSERT returns.
   */
  const catalogue = input.lines
    .map((line, index) => ({ line, index, id: randomUUID() }))
    .filter(({ line }) => line.saveToCatalogue && line.description.trim() !== "");
  const productIdForLine = new Map(catalogue.map(({ index, id }) => [index, id]));

  const preset = guestThemePreset(input.themeKey);
  const dueDate = input.dueDate || null;

  // Outside the transaction: an object-store write cannot join one, and a
  // rejected image must not roll the invoice back. Same file-then-row ordering
  // as `uploadBrandAssetAction`, including the cleanup on a failed commit.
  const logo = input.logo ? await storeGuestLogo(input.logo, user.businessId) : null;

  let number: string;
  try {
    number = await db.transaction(async (tx) => {
      const [client] = await tx
        .insert(clients)
        .values({
          businessId: user.businessId,
          companyName: clientName,
          contactPerson: input.client.contactPerson || null,
          email: input.client.email || null,
          billingAddressLine1: input.client.addressLine1 || null,
          billingAddressLine2: input.client.addressLine2 || null,
          billingCity: input.client.city || null,
          billingPostalCode: input.client.postalCode || null,
          billingCountry: input.client.country || null,
          taxNumber: input.client.taxNumber || null,
          currency: input.currency,
        })
        .returning({ id: clients.id });
      if (!client) throw new Error("The client row was not created.");

      if (catalogue.length > 0) {
        await tx.insert(products).values(
          catalogue.map(({ line, id }) => ({
            id,
            businessId: user.businessId,
            name: line.description.trim(),
            /*
             * `products_sku_unique` is a partial unique index on `sku` *alone*
             * (see src/db/schema.ts) — not (business_id, sku) — so it is
             * global: any code written here would eventually collide with
             * another tenant's. Guest lines carry no code anyway.
             */
            sku: null,
            defaultUnit: line.unit || "item",
            defaultUnitPrice: fromMajor(line.unitPrice, input.currency).amount,
            currency: input.currency,
            defaultTaxRatePercent: line.taxRatePercent || "0",
          })),
        );
      }

      /*
       * The preset becomes a real `themes` row for this business, pointed at by
       * this document alone: `isDefault: false`, so the account's own default
       * theme — the "Finvoyce Default" row `createOwnerRecord` provisions — keeps
       * governing everything else the account raises.
       */
      const [theme] = await tx
        .insert(themes)
        .values({
          ...themeColumnsFrom(preset.row),
          // The draft's chosen layout wins over the preset's hardcoded classic.
          layoutTemplateKey: input.layoutTemplateKey,
          businessId: user.businessId,
          name: preset.row.name ?? preset.label,
          scope: "account",
          isDefault: false,
          isSystem: false,
        })
        .returning({ id: themes.id });
      if (!theme) throw new Error("The theme row was not created.");

      let brandAssetId: string | null = null;
      if (logo) {
        const [asset] = await tx
          .insert(brandAssets)
          .values({
            businessId: user.businessId,
            name: input.business.name.trim() || "Logo",
            storagePath: logo.storagePath,
            originalFilename: `logo.${logo.asset.extension}`,
            mimeType: logo.asset.mimeType,
            byteSize: logo.asset.byteSize,
            width: logo.asset.width,
            height: logo.asset.height,
            checksum: logo.asset.checksum,
            // Never the account default, for the same reason as the theme.
            isDefault: false,
            uploadedByUserId: user.id,
          })
          .returning({ id: brandAssets.id });
        if (!asset) throw new Error("The logo row was not created.");
        brandAssetId = asset.id;
      }

      /*
       * Business details are the *account's*, not this document's. They are
       * written only into an account that has no settings row and has never
       * raised a document — i.e. one created moments ago to claim this draft.
       * Both checks run before the document below is inserted, so this claim
       * cannot count itself as the account's history.
       */
      const [existingSettings] = await tx
        .select({ businessId: settings.businessId })
        .from(settings)
        .where(eq(settings.businessId, user.businessId))
        .limit(1);
      const [existingDocument] = await tx
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.businessId, user.businessId))
        .limit(1);

      if (!existingSettings && !existingDocument) {
        await tx.insert(settings).values({
          businessId: user.businessId,
          businessName: input.business.name,
          contactEmail: input.business.email || null,
          contactPhone: input.business.phone || null,
          addressLine1: input.business.addressLine1 || null,
          addressLine2: input.business.addressLine2 || null,
          city: input.business.city || null,
          postalCode: input.business.postalCode || null,
          country: input.business.country || null,
          taxNumber: input.business.taxNumber || null,
          defaultCurrency: input.currency,
        });
      }

      // Inside the transaction, so a failed write hands the number back rather
      // than burning it and opening a gap in the sequence (§8).
      const allocated = await allocateNumber(GUEST_DOCUMENT_TYPE, user.businessId, tx);

      await tx.insert(documents).values({
        id: documentId,
        businessId: user.businessId,
        documentType: GUEST_DOCUMENT_TYPE,
        clientId: client.id,
        /*
         * Issued, not a numbered draft: it carries a real number and the
         * visitor has already been shown it on the sheet they built. The status
         * is derived the way `issuedStatus` in `@/lib/documents/actions` derives
         * it — that function is module-private to a `"use server"` file, which
         * may only export async functions, so it cannot be imported. An invoice
         * is billable, which collapses the derivation to this one line.
         *
         * Should one of these somehow reach the Issue button anyway,
         * `issueDocumentAction` is a no-op for a non-draft and, even for a
         * draft, reuses a number the row already carries — so no second number
         * is ever burned for this document.
         */
        status: dueDate && dueDate < todayIso() ? "overdue" : "unpaid",
        number: allocated.number,
        sequenceValue: allocated.sequenceValue,
        sequencePeriodKey: allocated.periodKey,
        issueDate: input.issueDate,
        dueDate,
        currency: input.currency,
        subtotalAmount: totals.subtotal.amount,
        discountTotalAmount: totals.discountTotal.amount,
        netTotalAmount: totals.netTotal.amount,
        taxTotalAmount: totals.taxTotal.amount,
        totalAmount: totals.total.amount,
        taxBreakdown,
        notes: input.notes || null,
        reference: input.reference || null,
        themeId: theme.id,
        brandAssetId,
        createdByUserId: user.id,
        // `sentAt` stays null. The invoice exists; nobody has been sent it.
      });

      await tx.insert(documentLineItems).values(
        input.lines.map((line, index) => {
          const computed = totals.lines[index]!;
          return {
            documentId,
            productId: productIdForLine.get(index) ?? null,
            description: line.description,
            quantity: line.quantity,
            unit: line.unit || null,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent || "0",
            taxRatePercent: line.taxRatePercent || "0",
            currency: input.currency,
            lineSubtotalAmount: computed.gross.amount,
            lineDiscountAmount: computed.discount.amount,
            lineNetAmount: computed.net.amount,
            lineTaxAmount: computed.tax.amount,
            // Through the money engine, never `net + tax` by hand.
            lineTotalAmount: add(computed.net, computed.tax).amount,
            sortOrder: index,
          };
        }),
      );

      return allocated.number;
    });
  } catch (error) {
    // The logo bytes were written before the transaction opened, so a rollback
    // leaves them orphaned unless they are removed here.
    if (logo) await deleteBrandFile(logo.storagePath);
    console.error("Guest draft claim failed", error);
    return { status: "error", message: GENERIC_FAILURE };
  }

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "created",
    summary: `Claimed from the landing page as ${number}.`,
    after: {
      total: toMajorString(totals.total),
      currency: input.currency,
      lines: input.lines.length,
    },
  });

  refresh();

  return {
    status: "ok",
    documentId,
    number,
    clientName,
    ...(input.logo && !logo ? { logoWarning: LOGO_WARNING } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * A preset's fields are optional and nullable — `ThemeRowLike` describes what a
 * *reader* may find on a theme row — while the insert wants a value or the key
 * absent, so that the column defaults apply. Dropping the empty entries turns
 * one into the other, and means a preset that gains a field needs no change
 * here. `id` is filtered out because the new row is a copy, never the same row.
 */
function themeColumnsFrom(row: ThemeRowLike): Partial<NewTheme> {
  const columns: Partial<NewTheme> = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === "id" || value === null || value === undefined) continue;
    // `Object.assign` rather than `columns[key] = value`: the keys are whatever
    // the preset chose to state, which is the point of copying it this way, and
    // a computed write into a typed target needs a key the compiler can name.
    Object.assign(columns, { [key]: value });
  }
  return columns;
}

interface StoredGuestLogo {
  storagePath: string;
  asset: ValidatedBrandUpload;
}

/**
 * Decode the draft's `data:` URI and put the bytes through the same validation
 * and the same object store as any uploaded logo. One brand pipeline, not a
 * second one that trusts a string a browser sent: `validateBrandBytes` sniffs
 * the real format, bounds the size and reads the dimensions, and `writeBrandFile`
 * namespaces the key under this business.
 *
 * Returns null for *every* failure rather than throwing. A logo sharp will not
 * decode, or an object store that happens to be down, must never cost someone
 * the account and the invoice they just made; the caller surfaces
 * {@link LOGO_WARNING} so the UI can say where to add it again.
 */
async function storeGuestLogo(
  dataUri: string,
  businessId: string,
): Promise<StoredGuestLogo | null> {
  try {
    const comma = dataUri.indexOf(",");
    const bytes = new Uint8Array(Buffer.from(dataUri.slice(comma + 1), "base64"));
    const declaredType = dataUri.slice("data:".length, dataUri.indexOf(";"));

    const asset = await validateBrandBytes(bytes, declaredType);
    const storagePath = await writeBrandFile(asset.bytes, asset.extension, businessId);
    return { storagePath, asset };
  } catch (error) {
    console.error("Guest logo could not be stored; claiming the invoice without it", error);
    return null;
  }
}
