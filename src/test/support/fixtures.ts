/**
 * Minimal, explicit fixture builders.
 *
 * Deliberately not `calculateDocumentTotals` + a line-item builder: the
 * aggregate queries under test (`src/lib/reports/queries.ts`,
 * `src/lib/documents/queries.ts`) read `documents.totalAmount` /
 * `netTotalAmount` / `taxTotalAmount` straight off the row and never touch
 * line items, so a fixture only needs those columns to already be correct —
 * the money engine's own arithmetic is covered by its own unit tests. Every
 * amount here is a plain minor-unit integer chosen so the expected aggregate
 * is easy to hand-check in the spec that uses it.
 */

import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import {
  brandAssets,
  businesses,
  clients,
  documents,
  expenses,
  payments,
  products,
  users,
  type DocumentStatus,
  type DocumentType,
  type NewBrandAsset,
  type NewBusiness,
  type NewClient,
  type NewDocument,
  type NewExpense,
  type NewPayment,
  type NewProduct,
  type NewUser,
  type PaymentMethod,
  type UserPermissions,
  type UserRole,
} from "@/db/schema";

let sequence = 0;
/** A short, collision-proof suffix — good enough within one test run. */
function unique(prefix: string): string {
  sequence += 1;
  return `${prefix}-${sequence}`;
}

/* -------------------------------------------------------------------------- */
/* Businesses (tenants)                                                       */
/* -------------------------------------------------------------------------- */

export interface BusinessFixture {
  name?: string;
}

export async function createBusiness(fixture: BusinessFixture = {}): Promise<{ id: string }> {
  const values: NewBusiness = { name: fixture.name ?? unique("Fixture Business") };
  const [row] = await db.insert(businesses).values(values).returning({ id: businesses.id });
  if (!row) throw new Error("Fixture insert into businesses returned no row.");
  return row;
}

/* -------------------------------------------------------------------------- */
/* Users                                                                      */
/* -------------------------------------------------------------------------- */

export interface UserFixture {
  businessId?: string;
  role?: UserRole;
  email?: string;
  name?: string;
  isActive?: boolean;
  permissions?: UserPermissions | null;
}

/**
 * Inserts a user row directly, bypassing `hashPassword` (bcrypt at cost 12,
 * ~200ms — paid many times over in `src/db/seed.ts` and the auth unit tests;
 * paying it again here for a password no test authenticates with would only
 * slow every RBAC spec down). Nothing in this suite signs in with a
 * plaintext password — `../auth.ts` mints sessions directly.
 *
 * When `businessId` is omitted a fresh business is created for this user, so
 * every existing single-tenant call site (`createUser({ role: "owner" })`)
 * keeps working unchanged and still gets its own isolated tenant.
 */
export async function createUser(fixture: UserFixture = {}): Promise<{
  id: string;
  email: string;
  role: UserRole;
  businessId: string;
}> {
  const businessId = fixture.businessId ?? (await createBusiness()).id;
  const values: NewUser = {
    businessId,
    email: fixture.email ?? `${unique("user")}@fixtures.test`,
    name: fixture.name ?? "Fixture User",
    role: fixture.role ?? "owner",
    hashedPassword: "unused-in-integration-tests",
    isActive: fixture.isActive ?? true,
    permissions: fixture.permissions ?? null,
  };
  const [row] = await db
    .insert(users)
    .values(values)
    .returning({ id: users.id, email: users.email, role: users.role, businessId: users.businessId });
  if (!row) throw new Error("Fixture insert into users returned no row.");
  return row;
}

/* -------------------------------------------------------------------------- */
/* Clients                                                                    */
/* -------------------------------------------------------------------------- */

export interface ClientFixture {
  businessId?: string;
  companyName?: string;
  currency?: string;
}

export async function createClient(
  fixture: ClientFixture = {},
): Promise<{ id: string; companyName: string; currency: string; businessId: string }> {
  const businessId = fixture.businessId ?? (await createBusiness()).id;
  const values: NewClient = {
    businessId,
    companyName: fixture.companyName ?? unique("Fixture Client"),
    currency: fixture.currency ?? "GBP",
  };
  const [row] = await db
    .insert(clients)
    .values(values)
    .returning({
      id: clients.id,
      companyName: clients.companyName,
      currency: clients.currency,
      businessId: clients.businessId,
    });
  if (!row) throw new Error("Fixture insert into clients returned no row.");
  return row;
}

/* -------------------------------------------------------------------------- */
/* Products                                                                   */
/* -------------------------------------------------------------------------- */

export interface ProductFixture {
  businessId?: string;
  name?: string;
  currency?: string;
  defaultUnitPrice?: number;
}

export async function createProduct(fixture: ProductFixture = {}) {
  const businessId = fixture.businessId ?? (await createBusiness()).id;
  const values: NewProduct = {
    businessId,
    name: fixture.name ?? unique("Fixture Product"),
    currency: fixture.currency ?? "GBP",
    defaultUnitPrice: fixture.defaultUnitPrice ?? 1000,
  };
  const [row] = await db.insert(products).values(values).returning();
  if (!row) throw new Error("Fixture insert into products returned no row.");
  return row;
}

/* -------------------------------------------------------------------------- */
/* Brand assets                                                               */
/* -------------------------------------------------------------------------- */

export interface BrandAssetFixture {
  businessId?: string;
  name?: string;
  storagePath?: string;
}

/**
 * `isDefault` is always `false` — `brand_assets_single_default` is a
 * *global* partial unique index (one default logo across every tenant, a
 * known cross-tenant schema gap flagged elsewhere), so two businesses each
 * inserting a default logo would collide on that index and this fixture
 * would fail for a reason unrelated to whatever it's backing.
 */
export async function createBrandAsset(fixture: BrandAssetFixture = {}) {
  const businessId = fixture.businessId ?? (await createBusiness()).id;
  const values: NewBrandAsset = {
    businessId,
    name: fixture.name ?? unique("Fixture Logo"),
    storagePath: fixture.storagePath ?? `${businessId}/${unique("logo")}.png`,
    originalFilename: "logo.png",
    mimeType: "image/png",
    byteSize: 128,
    isDefault: false,
  };
  const [row] = await db.insert(brandAssets).values(values).returning();
  if (!row) throw new Error("Fixture insert into brand_assets returned no row.");
  return row;
}

/* -------------------------------------------------------------------------- */
/* Expenses                                                                   */
/* -------------------------------------------------------------------------- */

export interface ExpenseFixture {
  businessId?: string;
  vendor?: string;
  expenseDate?: string;
  amount?: number;
}

export async function createExpense(fixture: ExpenseFixture = {}) {
  const businessId = fixture.businessId ?? (await createBusiness()).id;
  const values: NewExpense = {
    businessId,
    vendor: fixture.vendor ?? unique("Fixture Vendor"),
    expenseDate: fixture.expenseDate ?? isoDateOffset(0),
    amount: fixture.amount ?? 5_000,
  };
  const [row] = await db.insert(expenses).values(values).returning();
  if (!row) throw new Error("Fixture insert into expenses returned no row.");
  return row;
}

/* -------------------------------------------------------------------------- */
/* Documents                                                                  */
/* -------------------------------------------------------------------------- */

export interface DocumentFixture {
  businessId?: string;
  documentType?: DocumentType;
  status?: DocumentStatus;
  clientId: string;
  currency?: string;
  /** Minor units. Defaults to `totalMinor` (i.e. no tax) when omitted. */
  netMinor?: number;
  /** Minor units. Defaults to 0. */
  taxMinor?: number;
  totalMinor: number;
  issueDate: string;
  dueDate?: string | null;
  number?: string | null;
}

export async function createDocument(fixture: DocumentFixture) {
  const currency = fixture.currency ?? "GBP";
  // Default to the client's own business, never a fresh one — a document
  // whose business doesn't match its client's would be a fixture bug, not a
  // real state, and would confuse any query that joins the two.
  const businessId =
    fixture.businessId ??
    (await db.select({ businessId: clients.businessId }).from(clients).where(eq(clients.id, fixture.clientId)))[0]
      ?.businessId;
  if (!businessId) throw new Error("createDocument: could not resolve a businessId for this client.");
  const values: NewDocument = {
    businessId,
    documentType: fixture.documentType ?? "invoice",
    status: fixture.status ?? "unpaid",
    clientId: fixture.clientId,
    currency,
    issueDate: fixture.issueDate,
    dueDate: fixture.dueDate ?? null,
    number: fixture.number ?? null,
    subtotalAmount: fixture.netMinor ?? fixture.totalMinor,
    netTotalAmount: fixture.netMinor ?? fixture.totalMinor,
    taxTotalAmount: fixture.taxMinor ?? 0,
    totalAmount: fixture.totalMinor,
  };
  const [row] = await db.insert(documents).values(values).returning();
  if (!row) throw new Error("Fixture insert into documents returned no row.");
  return row;
}

/* -------------------------------------------------------------------------- */
/* Payments                                                                   */
/* -------------------------------------------------------------------------- */

export interface PaymentFixture {
  businessId?: string;
  documentId: string;
  amountMinor: number;
  currency?: string;
  paidAt?: Date;
  method?: PaymentMethod;
}

export async function createPayment(fixture: PaymentFixture) {
  const businessId =
    fixture.businessId ??
    (
      await db
        .select({ businessId: documents.businessId })
        .from(documents)
        .where(eq(documents.id, fixture.documentId))
    )[0]?.businessId;
  if (!businessId) throw new Error("createPayment: could not resolve a businessId for this document.");
  const values: NewPayment = {
    businessId,
    documentId: fixture.documentId,
    amount: fixture.amountMinor,
    currency: fixture.currency ?? "GBP",
    paidAt: fixture.paidAt ?? new Date(),
    method: fixture.method ?? "bank_transfer",
  };
  const [row] = await db.insert(payments).values(values).returning();
  if (!row) throw new Error("Fixture insert into payments returned no row.");
  return row;
}

/* -------------------------------------------------------------------------- */
/* Dates                                                                      */
/* -------------------------------------------------------------------------- */

/** "YYYY-MM-DD" `days` from today; negative is the past. Calendar, not clock. */
export function isoDateOffset(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
