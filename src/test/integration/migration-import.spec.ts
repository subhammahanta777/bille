/**
 * The migration importer end to end (§8): dry run matches and totals, the
 * commit actually writing clients, documents and a payment inside one
 * transaction, idempotent re-import on natural keys, numbering continuity
 * (`@/lib/documents/numbering` picking up after the imported max), and the
 * owner-only gate.
 */
import { describe, beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { clients, documents, payments } from "@/db/schema";
import { allocateNumber } from "@/lib/documents/numbering";
import { commitMigrationAction, previewMigrationAction } from "@/lib/migration/actions";
import { readTable } from "@/lib/migration/csv";
import { guessMapping } from "@/lib/migration/fields";

import { signInAs } from "../support/auth";
import { createUser, isoDateOffset } from "../support/fixtures";

const CLIENTS_CSV = [
  "Company name,Email,Contact person",
  "Acme Ltd,acme@example.com,Jane Doe",
  "Globex Inc,,John Roe",
].join("\n");

function documentsCsv(issuedDate: string, dueDate: string): string {
  return [
    "Number,Client name,Issue date,Due date,Total,Net total,Tax total,Status",
    `INV-0042,Acme Ltd,${issuedDate},,1200.00,1000.00,200.00,paid`,
    `INV-0043,Globex Inc,${issuedDate},${dueDate},500.00,,,unpaid`,
  ].join("\n");
}

function payload(clientsCsv: string, docsCsv: string) {
  const clientsTable = readTable(clientsCsv, ",");
  const documentsTable = readTable(docsCsv, ",");
  return {
    clients: {
      csv: clientsCsv,
      delimiter: ",",
      mapping: guessMapping("clients", clientsTable.headers) as Record<string, number>,
    },
    documents: {
      csv: docsCsv,
      delimiter: ",",
      mapping: guessMapping("documents", documentsTable.headers) as Record<string, number>,
    },
    options: { dateOrder: "dmy" as const, defaultCurrency: "GBP" },
  };
}

describe("migration importer", () => {
  let businessId: string;
  const issuedDate = isoDateOffset(-10);
  const dueDate = isoDateOffset(-5); // in the past — the unpaid invoice should land as overdue
  const input = payload(CLIENTS_CSV, documentsCsv(issuedDate, dueDate));

  beforeEach(async () => {
    const owner = await createUser({ role: "owner" });
    businessId = owner.businessId;
    await signInAs(owner.id);
  });

  it("previews without writing anything", async () => {
    const result = await previewMigrationAction(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.totals.clients).toEqual({ create: 2, update: 0, unchanged: 0, skip: 0, error: 0 });
    expect(result.data.totals.documents).toEqual({ create: 2, skip: 0, error: 0 });

    const paidRow = result.data.documents.find((row) => row.number === "INV-0042");
    expect(paidRow?.status).toBe("paid");
    expect(paidRow?.total).toBe("1200.00");

    const overdueRow = result.data.documents.find((row) => row.number === "INV-0043");
    expect(overdueRow?.status).toBe("overdue");
    expect(overdueRow?.total).toBe("500.00");

    const clientCount = await db.select().from(clients);
    const documentCount = await db.select().from(documents);
    expect(clientCount).toHaveLength(0);
    expect(documentCount).toHaveLength(0);
  });

  it("commits clients, documents, and a payment for the fully-paid invoice, in one pass", async () => {
    const result = await commitMigrationAction(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.totals.clients.created).toBe(2);
    expect(result.data.totals.documents.created).toBe(2);

    const clientRows = await db.select().from(clients);
    expect(clientRows).toHaveLength(2);
    expect(clientRows.map((c) => c.companyName).sort()).toEqual(["Acme Ltd", "Globex Inc"]);

    const [paidDoc] = await db.select().from(documents).where(eq(documents.number, "INV-0042"));
    expect(paidDoc?.status).toBe("paid");
    expect(paidDoc?.totalAmount).toBe(120_000);

    const [overdueDoc] = await db.select().from(documents).where(eq(documents.number, "INV-0043"));
    expect(overdueDoc?.status).toBe("overdue");
    expect(overdueDoc?.totalAmount).toBe(50_000);

    const paidPayments = await db.select().from(payments).where(eq(payments.documentId, paidDoc!.id));
    expect(paidPayments).toHaveLength(1);
    expect(paidPayments[0]?.amount).toBe(120_000);

    const overduePayments = await db.select().from(payments).where(eq(payments.documentId, overdueDoc!.id));
    expect(overduePayments).toHaveLength(0);
  });

  it("running the same import twice never duplicates a client or a document", async () => {
    await commitMigrationAction(input);
    const second = await commitMigrationAction(input);
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    expect(second.data.totals.clients.created).toBe(0);
    expect(second.data.totals.documents.created).toBe(0);
    expect(second.data.totals.documents.skipped).toBe(2);

    expect(await db.select().from(clients)).toHaveLength(2);
    expect(await db.select().from(documents)).toHaveLength(2);
  });

  it("advances numbering continuity so the next issued invoice picks up after the imported max", async () => {
    await commitMigrationAction(input);

    // INV-0043 is the higher of the two imported numbers.
    const allocated = await allocateNumber("invoice", businessId);
    expect(allocated.sequenceValue).toBe(44);
  });

  it("is refused for anyone but the owner", async () => {
    const teamMember = await createUser({ role: "team_member" });
    await signInAs(teamMember.id);

    const result = await commitMigrationAction(input);
    expect(result.ok).toBe(false);

    expect(await db.select().from(documents)).toHaveLength(0);
  });
});
