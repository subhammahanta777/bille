/**
 * The claim, end to end: `claimGuestDraftAction` turns the draft a signed-out
 * visitor built on `/` into a client, a catalogue, a theme and one numbered
 * invoice — against a real Postgres, because everything worth asserting here is
 * a property of the transaction rather than of the code inside it.
 *
 * Four of these tests exist for a specific way the claim can go wrong:
 *
 *  - a replay (a refresh mid-claim, a double-fired action) minting a second
 *    invoice, which `claimId` as the primary key is there to prevent;
 *  - a browser-supplied `claimId` that happens to name *another tenant's*
 *    document, which must neither be returned nor written over;
 *  - a returning user's business details and branding being repainted by
 *    whatever was typed on a marketing page;
 *  - a logo the image pipeline rejects costing someone the account and the
 *    invoice they just made.
 */
import { randomUUID } from "node:crypto";

import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db } from "@/db/client";
import {
  brandAssets,
  clients,
  documentLineItems,
  documents,
  products,
  settings,
  themes,
} from "@/db/schema";
import { todayIso } from "@/lib/documents/types";
import { claimGuestDraftAction } from "@/lib/landing/claim";
import type { GuestDraft } from "@/lib/landing/draft";

import { signInAs } from "../support/auth";
import {
  createBusiness,
  createClient,
  createDocument,
  createUser,
} from "../support/fixtures";

/**
 * Two lines: 2 days at 500 and 1 month at 100, both at 20% VAT. Subtotal
 * £1,100.00, tax £220.00, total £1,320.00 — hand-checkable, and only the first
 * line is ticked for the catalogue.
 */
function guestDraft(overrides: Partial<GuestDraft> = {}): GuestDraft {
  return {
    claimId: randomUUID(),
    savedAt: Date.now(),
    business: {
      name: "Guest Studio",
      email: "hello@guest.test",
      phone: "020 7946 0000",
      addressLine1: "1 Test Lane",
      addressLine2: "",
      city: "London",
      postalCode: "E1 6AN",
      country: "United Kingdom",
      taxNumber: "GB123456789",
    },
    client: {
      companyName: "Northwind Ltd",
      contactPerson: "Ada Lovelace",
      email: "ada@northwind.test",
      addressLine1: "9 Client Road",
      addressLine2: "",
      city: "Leeds",
      postalCode: "LS1 4AP",
      country: "United Kingdom",
      taxNumber: "",
    },
    currency: "GBP",
    issueDate: todayIso(),
    dueDate: "2099-01-01",
    reference: "PO-42",
    notes: "Thanks for the work.",
    themeKey: "ink",
    layoutTemplateKey: "classic",
    logo: null,
    lines: [
      {
        description: "Design work",
        quantity: "2",
        unit: "day",
        unitPrice: "500",
        discountPercent: "0",
        taxRatePercent: "20",
        saveToCatalogue: true,
      },
      {
        description: "Hosting",
        quantity: "1",
        unit: "month",
        unitPrice: "100",
        discountPercent: "0",
        taxRatePercent: "20",
        saveToCatalogue: false,
      },
    ],
    ...overrides,
  };
}

async function documentCount(businessId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(documents)
    .where(eq(documents.businessId, businessId));
  return row?.value ?? 0;
}

describe("claiming a guest draft", () => {
  it("writes one client, one catalogue entry and one numbered invoice for a fresh owner", async () => {
    const owner = await createUser({ role: "owner" });
    await signInAs(owner.id);

    const draft = guestDraft();
    const result = await claimGuestDraftAction(draft);

    expect(result).toMatchObject({
      status: "ok",
      // The draft's own id is the document's, so a replay has something to find.
      documentId: draft.claimId,
      number: "INV-26-001",
      clientName: "Northwind Ltd",
    });

    const clientRows = await db
      .select()
      .from(clients)
      .where(eq(clients.businessId, owner.businessId));
    expect(clientRows).toHaveLength(1);
    expect(clientRows[0]).toMatchObject({
      companyName: "Northwind Ltd",
      contactPerson: "Ada Lovelace",
      email: "ada@northwind.test",
      billingCity: "Leeds",
      currency: "GBP",
    });

    // Only the ticked line becomes a catalogue row, and never with a code —
    // `products_sku_unique` is global, not per business.
    const productRows = await db
      .select()
      .from(products)
      .where(eq(products.businessId, owner.businessId));
    expect(productRows).toHaveLength(1);
    expect(productRows[0]).toMatchObject({
      name: "Design work",
      sku: null,
      defaultUnit: "day",
      defaultUnitPrice: 50_000,
      currency: "GBP",
    });

    const [document] = await db
      .select()
      .from(documents)
      .where(eq(documents.businessId, owner.businessId));
    expect(document).toMatchObject({
      id: draft.claimId,
      documentType: "invoice",
      number: "INV-26-001",
      sequenceValue: 1,
      // Issued, not a numbered draft, and not overdue — the due date is 2099.
      status: "unpaid",
      clientId: clientRows[0]!.id,
      reference: "PO-42",
      subtotalAmount: 110_000,
      netTotalAmount: 110_000,
      taxTotalAmount: 22_000,
      totalAmount: 132_000,
    });

    const lineRows = await db
      .select()
      .from(documentLineItems)
      .where(eq(documentLineItems.documentId, draft.claimId))
      .orderBy(documentLineItems.sortOrder);
    expect(lineRows.map((row) => row.description)).toEqual(["Design work", "Hosting"]);
    expect(lineRows[0]).toMatchObject({ lineNetAmount: 100_000, lineTotalAmount: 120_000 });
    // The line points at the catalogue row it created; the unticked one cannot.
    expect(lineRows[0]?.productId).toBe(productRows[0]!.id);
    expect(lineRows[1]?.productId).toBeNull();

    // The chosen theme reaches this document alone — a real row, but never a
    // default, so nothing else the account raises inherits it.
    const [theme] = await db
      .select()
      .from(themes)
      .where(eq(themes.id, document!.themeId!));
    expect(theme).toMatchObject({
      name: "Ink",
      businessId: owner.businessId,
      primaryColor: "#1d1d1f",
      tableHeaderTextColor: "#ffffff",
      scope: "account",
      isDefault: false,
      isSystem: false,
    });

    // A brand-new account has nothing to overwrite, so the details typed on the
    // landing page become its settings.
    const [settingsRow] = await db
      .select()
      .from(settings)
      .where(eq(settings.businessId, owner.businessId));
    expect(settingsRow).toMatchObject({
      businessName: "Guest Studio",
      contactEmail: "hello@guest.test",
      city: "London",
      taxNumber: "GB123456789",
    });
  });

  it("claiming the same draft twice creates one invoice, not two", async () => {
    const owner = await createUser({ role: "owner" });
    await signInAs(owner.id);

    const draft = guestDraft();
    const first = await claimGuestDraftAction(draft);
    const second = await claimGuestDraftAction(draft);

    expect(first).toMatchObject({ status: "ok", documentId: draft.claimId });
    // The replay returns the row that already exists, unchanged and un-renumbered.
    expect(second).toMatchObject({
      status: "ok",
      documentId: draft.claimId,
      number: "INV-26-001",
      clientName: "Northwind Ltd",
    });

    expect(await documentCount(owner.businessId)).toBe(1);
    const [clientRows] = await db
      .select({ value: count() })
      .from(clients)
      .where(eq(clients.businessId, owner.businessId));
    expect(clientRows?.value).toBe(1);
  });

  it("a claimId that names another business's document neither returns nor touches it", async () => {
    const victim = await createBusiness();
    const victimClient = await createClient({ businessId: victim.id });
    const victimDocument = await createDocument({
      businessId: victim.id,
      clientId: victimClient.id,
      totalMinor: 99_900,
      issueDate: todayIso(),
      number: "INV-26-001",
    });

    const owner = await createUser({ role: "owner" });
    await signInAs(owner.id);

    // The id is browser-supplied; posting someone else's is one line of work.
    const draft = guestDraft({ claimId: victimDocument.id });
    const result = await claimGuestDraftAction(draft);

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.documentId).not.toBe(victimDocument.id);
    expect(result.clientName).toBe("Northwind Ltd");

    // The other tenant's invoice is exactly as it was.
    const [untouched] = await db
      .select()
      .from(documents)
      .where(eq(documents.id, victimDocument.id));
    expect(untouched).toMatchObject({
      businessId: victim.id,
      clientId: victimClient.id,
      totalAmount: 99_900,
      number: "INV-26-001",
    });
    expect(await documentCount(victim.id)).toBe(1);

    // ...and the claim still landed, under an id of its own.
    expect(await documentCount(owner.businessId)).toBe(1);
    const [claimed] = await db
      .select({ id: documents.id, totalAmount: documents.totalAmount })
      .from(documents)
      .where(eq(documents.businessId, owner.businessId));
    expect(claimed).toMatchObject({ id: result.documentId, totalAmount: 132_000 });
  });

  it("an established business keeps its own name and branding", async () => {
    const owner = await createUser({ role: "owner" });
    const existingClient = await createClient({ businessId: owner.businessId });
    await createDocument({
      businessId: owner.businessId,
      clientId: existingClient.id,
      totalMinor: 5_000,
      issueDate: todayIso(),
    });
    const [houseTheme] = await db
      .insert(themes)
      .values({
        businessId: owner.businessId,
        name: "House Style",
        scope: "account",
        isDefault: true,
        primaryColor: "#123456",
      })
      .returning({ id: themes.id });
    await db.insert(settings).values({
      businessId: owner.businessId,
      businessName: "Established Ltd",
      contactEmail: "accounts@established.test",
      defaultThemeId: houseTheme!.id,
    });

    await signInAs(owner.id);
    const result = await claimGuestDraftAction(guestDraft());
    expect(result.status).toBe("ok");

    // Nothing the visitor typed reached the account's own details.
    const [settingsRow] = await db
      .select()
      .from(settings)
      .where(eq(settings.businessId, owner.businessId));
    expect(settingsRow).toMatchObject({
      businessName: "Established Ltd",
      contactEmail: "accounts@established.test",
      defaultThemeId: houseTheme!.id,
    });

    // The guest theme exists, but as a document-level row: the account default
    // is still the one that was there before.
    const accountThemes = await db
      .select({ id: themes.id, name: themes.name, isDefault: themes.isDefault })
      .from(themes)
      .where(eq(themes.businessId, owner.businessId));
    expect(accountThemes.filter((row) => row.isDefault)).toEqual([
      { id: houseTheme!.id, name: "House Style", isDefault: true },
    ]);
  });

  it("saves the invoice without the logo when the image is rejected, and says so", async () => {
    const owner = await createUser({ role: "owner" });
    await signInAs(owner.id);

    // Well-formed as a data URI (so `guestDraftSchema` accepts it) but not a
    // PNG once decoded, which is what the brand pipeline actually checks.
    const draft = guestDraft({ logo: "data:image/png;base64,AAAAAAAA" });
    const result = await claimGuestDraftAction(draft);

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.logoWarning).toMatch(/branding/i);

    // The invoice is real; only the logo is missing.
    const [document] = await db
      .select({ brandAssetId: documents.brandAssetId, totalAmount: documents.totalAmount })
      .from(documents)
      .where(eq(documents.id, draft.claimId));
    expect(document).toMatchObject({ brandAssetId: null, totalAmount: 132_000 });
    const [assets] = await db
      .select({ value: count() })
      .from(brandAssets)
      .where(eq(brandAssets.businessId, owner.businessId));
    expect(assets?.value).toBe(0);
  });

  it("attaches a real logo to the claimed document only", async () => {
    const owner = await createUser({ role: "owner" });
    await signInAs(owner.id);

    // A genuine PNG, because `validateBrandBytes` decodes it rather than
    // trusting the declared type.
    const sharp = (await import("sharp")).default;
    const png = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#0066cc" },
    })
      .png()
      .toBuffer();

    const draft = guestDraft({ logo: `data:image/png;base64,${png.toString("base64")}` });
    const result = await claimGuestDraftAction(draft);

    expect(result).toMatchObject({ status: "ok" });
    if (result.status !== "ok") return;
    expect(result.logoWarning).toBeUndefined();

    const [asset] = await db
      .select()
      .from(brandAssets)
      .where(eq(brandAssets.businessId, owner.businessId));
    expect(asset).toMatchObject({
      mimeType: "image/png",
      width: 64,
      height: 64,
      // Never the account default — the logo belongs to this document.
      isDefault: false,
    });

    const [document] = await db
      .select({ brandAssetId: documents.brandAssetId })
      .from(documents)
      .where(eq(documents.id, draft.claimId));
    expect(document?.brandAssetId).toBe(asset!.id);
  });

  it("refuses an accountant without writing or destroying anything", async () => {
    const accountant = await createUser({ role: "accountant" });
    await signInAs(accountant.id);

    const result = await claimGuestDraftAction(guestDraft());

    expect(result.status).toBe("error");
    if (result.status !== "error") return;
    expect(result.message).toMatch(/cannot create documents/i);
    expect(await documentCount(accountant.businessId)).toBe(0);
    const [clientRows] = await db
      .select({ value: count() })
      .from(clients)
      .where(eq(clients.businessId, accountant.businessId));
    expect(clientRows?.value).toBe(0);
  });
});
