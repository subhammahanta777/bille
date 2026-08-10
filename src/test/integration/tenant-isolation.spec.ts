/**
 * Cross-tenant isolation: business B, in every way it can reach the system —
 * direct query, Server Action, and the v1 API — must never see or touch
 * business A's rows. Every cross-tenant read returns `null` / an empty list
 * (the app's 404-shaped "not found", never a 403 that would confirm the row
 * exists) and every cross-tenant write is refused before anything changes.
 *
 * One business per resource type is not enough — a leak in a join (e.g. a
 * report that filters `documents` by business but joins `clients` with no
 * matching filter) only shows up when the *other* business also has rows in
 * the joined table. Business A and B here both get a full set: client,
 * product, invoice, payment, expense, brand asset.
 */
import { describe, expect, it } from "vitest";

import { getClientApi, listClientsApi } from "@/lib/api/resources/clients";
import { getDocumentApi, listDocumentsApi } from "@/lib/api/resources/documents";
import { listPaymentsApi } from "@/lib/api/resources/payments";
import { getProductApi, listProductsApi } from "@/lib/api/resources/products";
import { GET as getBrandAsset } from "@/app/api/brand/[assetId]/route";
import { archiveClientAction, updateClientAction } from "@/lib/clients/actions";
import { emptyClientFormState } from "@/lib/clients/schema";
import { getClientById, listClients } from "@/lib/clients/queries";
import {
  documentNumberForBusiness,
  getDocumentDetail,
  getDocumentForEditing,
  listDocuments,
} from "@/lib/documents/queries";
import { buildDocumentRenderModel, buildEditorRenderModel } from "@/lib/render/view";
import {
  issueDocumentAction,
  recordPaymentAction,
  saveDocumentAction,
} from "@/lib/documents/actions";
import { emptyDocumentFormState, emptyPaymentFormState } from "@/lib/documents/schema";
import { parseExpenseFilters } from "@/lib/expenses/filters";
import { getExpenseById, listExpenses } from "@/lib/expenses/queries";
import { getProductById, listProducts } from "@/lib/products/queries";
import { saveProductAction } from "@/lib/products/actions";
import { emptyProductFormValues, idleProductFormState } from "@/lib/products/schema";
import { todayIso } from "@/lib/documents/types";
import { writeBrandFile } from "@/lib/brand/storage";
import { db } from "@/db/client";
import { brandAssets, documents, themes } from "@/db/schema";
import { eq, inArray } from "drizzle-orm";
import { countActiveOwners, countLiveSessions, getTeamMember, listTeamMembers } from "@/lib/team/queries";

import { signInAs } from "../support/auth";
import {
  createBrandAsset,
  createBusiness,
  createClient,
  createDocument,
  createExpense,
  createPayment,
  createProduct,
  createUser,
} from "../support/fixtures";

/** One fully-populated tenant: owner, client, product, invoice, payment, expense, logo. */
async function seedTenant() {
  const business = await createBusiness();
  const owner = await createUser({ role: "owner", businessId: business.id });
  const client = await createClient({ businessId: business.id });
  const product = await createProduct({ businessId: business.id });
  const document = await createDocument({
    businessId: business.id,
    clientId: client.id,
    totalMinor: 10_000,
    issueDate: todayIso(),
    dueDate: "2099-01-01",
  });
  const payment = await createPayment({
    businessId: business.id,
    documentId: document.id,
    amountMinor: 5_000,
  });
  const expense = await createExpense({ businessId: business.id });

  // Write real bytes to disk so the brand-asset route's "not found" branch
  // (missing file) can never be confused with its "not your tenant" branch.
  const storagePath = await writeBrandFile(new Uint8Array([137, 80, 78, 71]), "png", business.id);
  const [brandAsset] = await db
    .update(brandAssets)
    .set({ storagePath })
    .where(eq(brandAssets.id, (await createBrandAsset({ businessId: business.id })).id))
    .returning();
  if (!brandAsset) throw new Error("brand asset fixture update returned no row");

  return { business, owner, client, product, document, payment, expense, brandAsset };
}

describe("cross-tenant isolation", () => {
  it("an owner sees only members and sessions from their own business", async () => {
    const a = await seedTenant();
    const b = await seedTenant();

    await signInAs(b.owner.id);

    const members = await listTeamMembers();
    expect(members.map((member) => member.id)).toEqual([b.owner.id]);
    expect(await getTeamMember(a.owner.id)).toBeNull();
    expect(await countActiveOwners()).toBe(1);
    expect(await countLiveSessions()).toBe(1);
  });

  it("business B cannot reach any of business A's resources through queries, actions, or the v1 API", async () => {
    const a = await seedTenant();
    const b = await seedTenant();

    // ---- signed in as B's owner throughout -----------------------------
    await signInAs(b.owner.id);

    /* ---------------------------- Clients ---------------------------- */

    expect(await getClientById(a.client.id)).toBeNull();
    const clientList = await listClients({});
    expect(clientList.rows.some((row) => row.id === a.client.id)).toBe(false);
    expect(clientList.rows.some((row) => row.id === b.client.id)).toBe(true);

    // v1 API — B's token context against A's client id.
    expect(await getClientApi(a.client.id, b.business.id)).toBeNull();
    const clientPage = await listClientsApi(b.business.id, { limit: 50, offset: 0 });
    expect(clientPage.data.some((row) => row.id === a.client.id)).toBe(false);

    // Server Action write path.
    const updateForm = new FormData();
    updateForm.set("companyName", "Hijacked");
    updateForm.set("currency", "GBP");
    const updateResult = await updateClientAction(a.client.id, emptyClientFormState, updateForm);
    expect(updateResult.status).toBe("error");
    const archiveResult = await archiveClientAction(a.client.id);
    expect(archiveResult.ok).toBe(false);
    // A's row is untouched.
    await signInAs(a.owner.id);
    expect((await getClientById(a.client.id))?.companyName).toBe(a.client.companyName);
    await signInAs(b.owner.id);

    /* ---------------------------- Products ---------------------------- */

    expect(await getProductById(a.product.id)).toBeNull();
    const productList = await listProducts({});
    expect(productList.rows.some((row) => row.id === a.product.id)).toBe(false);

    expect(await getProductApi(a.product.id, b.business.id)).toBeNull();
    const productPage = await listProductsApi(b.business.id, { limit: 50, offset: 0 });
    expect(productPage.data.some((row) => row.id === a.product.id)).toBe(false);

    const productForm = new FormData();
    productForm.set("id", a.product.id);
    productForm.set("name", "Hijacked Product");
    productForm.set("defaultUnit", "item");
    productForm.set("defaultUnitPrice", "10.00");
    productForm.set("currency", "GBP");
    productForm.set("defaultTaxRatePercent", "20");
    productForm.set("isActive", "on");
    const productResult = await saveProductAction(
      idleProductFormState(emptyProductFormValues()),
      productForm,
    );
    expect(productResult.status).toBe("error");

    /* --------------------------- Documents ----------------------------- */

    expect(await getDocumentDetail(a.document.id)).toBeNull();
    expect(await getDocumentForEditing(a.document.id)).toBeNull();
    const documentList = await listDocuments({});
    expect(documentList.rows.some((row) => row.id === a.document.id)).toBe(false);

    expect(await getDocumentApi(a.document.id, b.business.id)).toBeNull();
    const documentPage = await listDocumentsApi(b.business.id, { limit: 50, offset: 0 });
    expect(documentPage.data.some((row) => row.id === a.document.id)).toBe(false);

    // The render model behind GET /api/documents/[id]/pdf. Scoped to B's
    // business it must refuse A's document; unscoped it still resolves (the
    // public-link and worker callers rely on that), which is exactly why the
    // authenticated route has to pass the scope.
    expect(await buildDocumentRenderModel(a.document.id, { businessId: b.business.id })).toBeNull();
    expect(await buildDocumentRenderModel(a.document.id, { businessId: a.business.id })).not.toBeNull();

    // The live editor preview builds its model from *browser-supplied* ids, so
    // A's client id posted by B must resolve to no client at all rather than
    // print A's company name and billing address on B's sheet.
    const leakedClient = await buildEditorRenderModel(
      {
        documentType: "invoice",
        clientId: a.client.id,
        issueDate: todayIso(),
        deliveryDate: "",
        dueDate: "",
        currency: "GBP",
        reference: "",
        notes: "",
        footerText: "",
        paymentInstructions: "",
        depositPercent: "",
        themeId: "",
        brandAssetId: "",
        lines: [
          {
            productId: null,
            description: "Consulting",
            quantity: "1",
            unit: "",
            unitPrice: "100",
            discountPercent: "0",
            taxRatePercent: "20",
          },
        ],
      },
      { businessId: b.business.id, number: "INV-0001", createdByName: null },
    );
    expect(leakedClient.view.client).toBeNull();
    expect(leakedClient.view.totals.total.amount).toBe(12_000);

    // The number the preview prints is never taken from the request either.
    expect(await documentNumberForBusiness(a.document.id, b.business.id)).toBeNull();

    // Cross-tenant client disclosure through a stored document. `clientId`
    // arrives in the browser payload, so `saveDocumentAction` must refuse one
    // that belongs to another business rather than store it — otherwise the
    // render path would print A's client's name, address and tax number onto
    // B's document.
    const foreignClientForm = new FormData();
    foreignClientForm.set("id", "");
    foreignClientForm.set("intent", "draft");
    foreignClientForm.set(
      "payload",
      JSON.stringify({
        documentType: "invoice",
        clientId: a.client.id,
        issueDate: todayIso(),
        currency: "GBP",
        lines: [{ description: "x", quantity: "1", unitPrice: "1", taxRatePercent: "0" }],
      }),
    );
    const foreignClientResult = await saveDocumentAction(emptyDocumentFormState, foreignClientForm);
    expect(foreignClientResult.status).toBe("error");

    // Defence in depth at the render layer: even a document that already holds
    // a foreign client id (legacy data, or a write that predates the guard)
    // renders no client rather than the other tenant's details, because the
    // render path scopes the client lookup to the document's own business.
    const poisoned = await createDocument({
      businessId: b.business.id,
      clientId: a.client.id,
      number: "INV-POISON",
      issueDate: todayIso(),
      totalMinor: 5_000,
    });
    const poisonedModel = await buildDocumentRenderModel(poisoned.id, { businessId: b.business.id });
    expect(poisonedModel).not.toBeNull();
    expect(poisonedModel?.view.client).toBeNull();

    // recordPaymentAction against A's document, while signed in as B.
    const paymentForm = new FormData();
    paymentForm.set("documentId", a.document.id);
    paymentForm.set("amount", "10.00");
    paymentForm.set("paidAt", todayIso());
    paymentForm.set("method", "bank_transfer");
    const paymentResult = await recordPaymentAction(emptyPaymentFormState, paymentForm);
    expect(paymentResult.status).toBe("error");

    /* ---------------------------- Payments ------------------------------ */

    // Listing A's document's payments through B's token context.
    const paymentsForADoc = await listPaymentsApi(a.document.id, b.business.id);
    expect(paymentsForADoc).toEqual([]);

    /* ---------------------------- Expenses ------------------------------ */

    expect(await getExpenseById(a.expense.id)).toBeNull();
    const expenseList = await listExpenses(parseExpenseFilters({ period: "all" }));
    expect(expenseList.rows.some((row) => row.id === a.expense.id)).toBe(false);

    /* ------------------------- Brand asset route ------------------------ */
    // Flagged by the branding agent as highest risk: the direct-fetch-by-id
    // route for an uploaded logo.
    const request = new Request(`https://example.test/api/brand/${a.brandAsset.id}`);
    const response = await getBrandAsset(request, {
      params: Promise.resolve({ assetId: a.brandAsset.id }),
    });
    expect(response.status).toBe(404);

    // Control: B's own brand asset id, same route, same session — must not
    // 404, proving the 404 above is tenancy, not a broken route.
    const ownRequest = new Request(`https://example.test/api/brand/${b.brandAsset.id}`);
    const ownResponse = await getBrandAsset(ownRequest, {
      params: Promise.resolve({ assetId: b.brandAsset.id }),
    });
    expect(ownResponse.status).not.toBe(404);
  });
});

/**
 * The regression migration 0002_equal_piledriver fixes (docs/HANDOFF-2026-08-10.md):
 * `brand_assets_single_default`, `themes_single_account_default` and
 * `themes_single_document_type_default` were global partial unique indexes —
 * at most one default logo/theme in the *entire database*, not per business.
 * The second business to set its own default would hit a unique-violation on
 * a row it can't even see. This proves the fix directly against the index,
 * not just the application code sitting on top of it.
 */
describe("default logo/theme independence across tenants", () => {
  it("two businesses can each hold their own default brand asset", async () => {
    const a = await createBusiness();
    const b = await createBusiness();

    await expect(
      createBrandAsset({ businessId: a.id, isDefault: true }),
    ).resolves.toBeTruthy();
    await expect(
      createBrandAsset({ businessId: b.id, isDefault: true }),
    ).resolves.toBeTruthy();
  });

  it("two businesses can each hold their own account-default theme", async () => {
    const a = await createBusiness();
    const b = await createBusiness();

    await expect(
      db.insert(themes).values({ businessId: a.id, name: "A theme", scope: "account", isDefault: true }),
    ).resolves.toBeTruthy();
    await expect(
      db.insert(themes).values({ businessId: b.id, name: "B theme", scope: "account", isDefault: true }),
    ).resolves.toBeTruthy();
  });

  it("two businesses can each hold their own default theme for the same document type", async () => {
    const a = await createBusiness();
    const b = await createBusiness();

    await expect(
      db.insert(themes).values({
        businessId: a.id,
        name: "A invoice theme",
        scope: "document_type",
        documentType: "invoice",
        isDefault: true,
      }),
    ).resolves.toBeTruthy();
    await expect(
      db.insert(themes).values({
        businessId: b.id,
        name: "B invoice theme",
        scope: "document_type",
        documentType: "invoice",
        isDefault: true,
      }),
    ).resolves.toBeTruthy();
  });
});

describe("document-number independence across tenants", () => {
  it("two businesses can issue the same document number", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    const aClient = await createClient({ businessId: a.id });
    const bClient = await createClient({ businessId: b.id });

    await expect(
      createDocument({
        businessId: a.id,
        clientId: aClient.id,
        totalMinor: 100,
        issueDate: todayIso(),
        number: "INV-26-001",
      }),
    ).resolves.toBeTruthy();
    await expect(
      createDocument({
        businessId: b.id,
        clientId: bClient.id,
        totalMinor: 100,
        issueDate: todayIso(),
        number: "INV-26-001",
      }),
    ).resolves.toBeTruthy();
  });

  it("two tenants can issue their first invoice through the real action", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    const aOwner = await createUser({ businessId: a.id });
    const bOwner = await createUser({ businessId: b.id });
    const aClient = await createClient({ businessId: a.id });
    const bClient = await createClient({ businessId: b.id });
    const aDraft = await createDocument({
      businessId: a.id,
      clientId: aClient.id,
      status: "draft",
      totalMinor: 100,
      issueDate: todayIso(),
    });
    const bDraft = await createDocument({
      businessId: b.id,
      clientId: bClient.id,
      status: "draft",
      totalMinor: 100,
      issueDate: todayIso(),
    });

    await signInAs(aOwner.id);
    await issueDocumentAction(aDraft.id);
    await signInAs(bOwner.id);
    await issueDocumentAction(bDraft.id);

    const issued = await db
      .select({ businessId: documents.businessId, number: documents.number, status: documents.status })
      .from(documents)
      .where(inArray(documents.id, [aDraft.id, bDraft.id]));
    expect(issued).toHaveLength(2);
    expect(issued.every((row) => row.number === "INV-26-001" && row.status === "unpaid")).toBe(true);
  });
});
