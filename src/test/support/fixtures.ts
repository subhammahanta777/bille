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

import { db } from "@/db/client";
import {
  clients,
  documents,
  payments,
  users,
  type DocumentStatus,
  type DocumentType,
  type NewClient,
  type NewDocument,
  type NewPayment,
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
/* Users                                                                      */
/* -------------------------------------------------------------------------- */

export interface UserFixture {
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
 */
export async function createUser(fixture: UserFixture = {}): Promise<{
  id: string;
  email: string;
  role: UserRole;
}> {
  const values: NewUser = {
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
    .returning({ id: users.id, email: users.email, role: users.role });
  if (!row) throw new Error("Fixture insert into users returned no row.");
  return row;
}

/* -------------------------------------------------------------------------- */
/* Clients                                                                    */
/* -------------------------------------------------------------------------- */

export interface ClientFixture {
  companyName?: string;
  currency?: string;
}

export async function createClient(
  fixture: ClientFixture = {},
): Promise<{ id: string; companyName: string; currency: string }> {
  const values: NewClient = {
    companyName: fixture.companyName ?? unique("Fixture Client"),
    currency: fixture.currency ?? "GBP",
  };
  const [row] = await db
    .insert(clients)
    .values(values)
    .returning({ id: clients.id, companyName: clients.companyName, currency: clients.currency });
  if (!row) throw new Error("Fixture insert into clients returned no row.");
  return row;
}

/* -------------------------------------------------------------------------- */
/* Documents                                                                  */
/* -------------------------------------------------------------------------- */

export interface DocumentFixture {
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
  const values: NewDocument = {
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
  documentId: string;
  amountMinor: number;
  currency?: string;
  paidAt?: Date;
  method?: PaymentMethod;
}

export async function createPayment(fixture: PaymentFixture) {
  const values: NewPayment = {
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
