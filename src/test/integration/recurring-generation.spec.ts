/**
 * Recurring-invoice generation, against real Postgres — specifically the gap
 * documented in `src/lib/recurring/scheduler.ts`'s doc comment: a BullMQ tick
 * has no session, so the worker must not rely on the session-scoped
 * `generateDueInvoices()`. Two things are proven here:
 *
 *  1. `generateDueInvoicesForBusinessId()` (`@/lib/recurring/actions.ts`) only
 *     ever touches the one business it's given, even when another business
 *     also has due recurring invoices.
 *  2. `runDueGeneration()` (`@/lib/recurring/scheduler.ts`), the actual worker
 *     tick, loops every business in the table and generates for all of them
 *     in one call — not just one.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { documents, recurringInvoiceLineItems, recurringInvoices } from "@/db/schema";
import {
  createRecurringInvoiceAction,
  generateDueInvoicesForBusinessId,
} from "@/lib/recurring/actions";
import { runDueGeneration } from "@/lib/recurring/scheduler";

import { signInAs } from "../support/auth";
import { createClient, createProduct, createUser, isoDateOffset } from "../support/fixtures";

/** A minimal due, active, one-line recurring definition for `clientId`. */
async function createDueRecurringInvoice(businessId: string, clientId: string) {
  const [definition] = await db
    .insert(recurringInvoices)
    .values({
      businessId,
      clientId,
      name: "Fixture recurring invoice",
      interval: "monthly",
      startDate: isoDateOffset(-30),
      nextRunDate: isoDateOffset(-1), // due yesterday
      currency: "GBP",
    })
    .returning({ id: recurringInvoices.id });
  if (!definition) throw new Error("Fixture insert into recurringInvoices returned no row.");

  await db.insert(recurringInvoiceLineItems).values({
    recurringInvoiceId: definition.id,
    description: "Fixture line",
    quantity: "1",
    unitPrice: "100.00",
    discountPercent: "0",
    taxRatePercent: "0",
    sortOrder: 0,
  });

  return definition.id;
}

describe("recurring generation, scoped by business", () => {
  let businessA: string;
  let businessB: string;
  let recurringA: string;
  let recurringB: string;

  beforeEach(async () => {
    const clientA = await createClient();
    const clientB = await createClient();
    businessA = clientA.businessId;
    businessB = clientB.businessId;
    recurringA = await createDueRecurringInvoice(businessA, clientA.id);
    recurringB = await createDueRecurringInvoice(businessB, clientB.id);
  });

  it("generateDueInvoicesForBusinessId never touches another business's due invoices", async () => {
    const result = await generateDueInvoicesForBusinessId(businessA);

    expect(result.generated).toBe(1);
    const [generated] = await db
      .select({ businessId: documents.businessId, recurringInvoiceId: documents.recurringInvoiceId })
      .from(documents)
      .where(eq(documents.id, result.documentIds[0]!));
    expect(generated?.businessId).toBe(businessA);
    expect(generated?.recurringInvoiceId).toBe(recurringA);

    // Business B's definition is untouched: no document, next run date unmoved.
    const bDocs = await db.select().from(documents).where(eq(documents.businessId, businessB));
    expect(bDocs).toHaveLength(0);
    const [bDefinition] = await db
      .select({ nextRunDate: recurringInvoices.nextRunDate, occurrencesGenerated: recurringInvoices.occurrencesGenerated })
      .from(recurringInvoices)
      .where(eq(recurringInvoices.id, recurringB));
    expect(bDefinition?.occurrencesGenerated).toBe(0);
  });

  it("runDueGeneration (the worker tick) generates for every business, not just one", async () => {
    const result = await runDueGeneration();

    expect(result.skipped).toBe(false);
    expect(result.generated).toBe(2);

    const generatedBusinessIds = new Set(
      (
        await db
          .select({ businessId: documents.businessId })
          .from(documents)
          .where(eq(documents.recurringInvoiceId, recurringA))
      )
        .map((r) => r.businessId)
        .concat(
          (
            await db
              .select({ businessId: documents.businessId })
              .from(documents)
              .where(eq(documents.recurringInvoiceId, recurringB))
          ).map((r) => r.businessId),
        ),
    );
    expect(generatedBusinessIds).toEqual(new Set([businessA, businessB]));
  });
});

describe("recurring definition creation", () => {
  it("creates a tenant-scoped definition and catalogue line", async () => {
    const client = await createClient({ currency: "GBP" });
    const owner = await createUser({ businessId: client.businessId });
    const product = await createProduct({
      businessId: client.businessId,
      currency: "GBP",
      defaultUnitPrice: 12_345,
    });
    await signInAs(owner.id);

    const form = new FormData();
    form.set("name", "Monthly care");
    form.set("clientId", client.id);
    form.set("productId", product.id);
    form.set("quantity", "2");
    form.set("interval", "monthly");
    form.set("intervalCount", "1");
    form.set("startDate", isoDateOffset(0));
    form.set("dueInDays", "14");

    await expect(
      createRecurringInvoiceAction({ status: "idle" }, form),
    ).rejects.toThrow("NEXT_REDIRECT to /recurring");

    const [definition] = await db
      .select()
      .from(recurringInvoices)
      .where(eq(recurringInvoices.businessId, client.businessId));
    expect(definition).toMatchObject({
      name: "Monthly care",
      clientId: client.id,
      currency: "GBP",
      dueInDays: 14,
    });
    const [line] = await db
      .select()
      .from(recurringInvoiceLineItems)
      .where(eq(recurringInvoiceLineItems.recurringInvoiceId, definition!.id));
    expect(line).toMatchObject({ productId: product.id, quantity: "2.000000", unitPrice: "123.450000" });
  });
});
