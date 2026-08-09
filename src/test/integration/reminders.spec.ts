/**
 * The payment-reminders evaluator, against real Postgres. `evaluate.test.ts`
 * (the default `pnpm run test` suite) covers the orchestration logic with
 * every collaborator mocked; this spec is the other half — the real dedup
 * query, the real settings row, the real audit trail — including the
 * double-send case the task brief calls out by name: a second run of the
 * evaluator must not queue a reminder that already has a record.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";

import { db } from "@/db/client";
import { auditLog, clients, documents, settings } from "@/db/schema";
import { evaluateReminders } from "@/lib/reminders/evaluate";
import { listReminderHistory, REMINDER_ENTITY_TYPE } from "@/lib/reminders/log";
import { sendReminderNowAction } from "@/lib/reminders/actions";

import { signInAs } from "../support/auth";
import { createDocument, createUser, isoDateOffset } from "../support/fixtures";

function sendReminderForm(documentId: string): FormData {
  const form = new FormData();
  form.set("documentId", documentId);
  return form;
}

/** `createClient` (fixtures.ts) has no `email` field — reminders need one. */
let businessId: string;

async function createClientWithEmail(email: string | null) {
  const [row] = await db
    .insert(clients)
    .values({ businessId, companyName: "Fixture Client", email, currency: "GBP" })
    .returning({ id: clients.id, email: clients.email });
  if (!row) throw new Error("client insert returned no row");
  return row;
}

async function setReminderSettings(overrides: Partial<typeof settings.$inferInsert> = {}) {
  await db
    .insert(settings)
    .values({
      businessId,
      remindersEnabled: true,
      reminderRules: [
        { offsetDays: -3, enabled: true },
        { offsetDays: 7, enabled: true },
      ],
      ...overrides,
    })
    .onConflictDoUpdate({
      target: settings.businessId,
      set: {
        remindersEnabled: true,
        reminderRules: [
          { offsetDays: -3, enabled: true },
          { offsetDays: 7, enabled: true },
        ],
        ...overrides,
      },
    });
}

describe("evaluateReminders against real Postgres", () => {
  beforeEach(async () => {
    const owner = await createUser({ role: "owner" });
    businessId = owner.businessId;
  });
  it("does nothing while reminders are disabled", async () => {
    await setReminderSettings({ remindersEnabled: false });
    const client = await createClientWithEmail("client@fixtures.test");
    await createDocument({
      status: "overdue",
      clientId: client.id,
      totalMinor: 10_000,
      issueDate: isoDateOffset(-20),
      dueDate: isoDateOffset(-3), // diffDays = 3, would match the -3 rule if enabled
    });

    const result = await evaluateReminders(businessId);
    expect(result).toEqual({ candidates: 0, sent: 0, alreadySent: 0 });
  });

  it("skips a document whose client has no email on file", async () => {
    await setReminderSettings();
    const client = await createClientWithEmail(null);
    await createDocument({
      status: "overdue",
      clientId: client.id,
      totalMinor: 10_000,
      issueDate: isoDateOffset(-20),
      dueDate: isoDateOffset(-3),
    });

    const result = await evaluateReminders(businessId);
    expect(result).toEqual({ candidates: 0, sent: 0, alreadySent: 0 });
  });

  it("never reminds on a paid, draft or cancelled document", async () => {
    await setReminderSettings();
    const client = await createClientWithEmail("client@fixtures.test");
    for (const status of ["paid", "draft", "cancelled"] as const) {
      await createDocument({
        status,
        clientId: client.id,
        totalMinor: 10_000,
        issueDate: isoDateOffset(-20),
        dueDate: isoDateOffset(-3),
      });
    }

    const result = await evaluateReminders(businessId);
    expect(result).toEqual({ candidates: 0, sent: 0, alreadySent: 0 });
  });

  it("sends the due rule, records it, and stamps lastReminderSentAt", async () => {
    await setReminderSettings();
    const client = await createClientWithEmail("client@fixtures.test");
    const document = await createDocument({
      status: "overdue",
      clientId: client.id,
      totalMinor: 50_000,
      issueDate: isoDateOffset(-20),
      dueDate: isoDateOffset(-3), // diffDays = 3, rule -3 is due (3 >= -3); rule 7 is not (3 >= 7 is false)
    });

    const result = await evaluateReminders(businessId);
    expect(result).toEqual({ candidates: 1, sent: 1, alreadySent: 0 });

    const history = await listReminderHistory(businessId, document.id);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ offsetDays: -3, manual: false, sentBy: null });

    const [row] = await db.select().from(documents).where(eq(documents.id, document.id));
    expect(row?.lastReminderSentAt).not.toBeNull();

    const auditRows = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityType, REMINDER_ENTITY_TYPE), eq(auditLog.entityId, document.id)));
    expect(auditRows).toHaveLength(1);
  });

  it("the double-send case: a second run never queues the same rule for the same document twice", async () => {
    await setReminderSettings();
    const client = await createClientWithEmail("client@fixtures.test");
    const document = await createDocument({
      status: "overdue",
      clientId: client.id,
      totalMinor: 50_000,
      issueDate: isoDateOffset(-20),
      dueDate: isoDateOffset(-3),
    });

    const first = await evaluateReminders(businessId);
    expect(first).toEqual({ candidates: 1, sent: 1, alreadySent: 0 });

    const second = await evaluateReminders(businessId);
    expect(second).toEqual({ candidates: 1, sent: 0, alreadySent: 1 });

    // Still exactly one record, not two.
    const history = await listReminderHistory(businessId, document.id);
    expect(history).toHaveLength(1);
  });

  it("catches up a rule whose day has already passed without re-sending an earlier one", async () => {
    await setReminderSettings();
    const client = await createClientWithEmail("client@fixtures.test");
    const document = await createDocument({
      status: "overdue",
      clientId: client.id,
      totalMinor: 50_000,
      issueDate: isoDateOffset(-20),
      dueDate: isoDateOffset(-10), // diffDays = 10: both -3 and 7 are due
    });

    const result = await evaluateReminders(businessId);
    expect(result).toEqual({ candidates: 1, sent: 2, alreadySent: 0 });

    const history = await listReminderHistory(businessId, document.id);
    expect(history.map((entry) => entry.offsetDays).sort()).toEqual([-3, 7]);

    // Running again sends nothing new.
    const again = await evaluateReminders(businessId);
    expect(again).toEqual({ candidates: 1, sent: 0, alreadySent: 2 });
  });
});

describe("sendReminderNowAction", () => {
  it("an owner can send a manual reminder, recorded as manual and exempt from the rule dedup", async () => {
    const owner = await createUser({ role: "owner" });
    businessId = owner.businessId;
    await signInAs(owner.id);

    const client = await createClientWithEmail("client@fixtures.test");
    const document = await createDocument({
      status: "overdue",
      clientId: client.id,
      totalMinor: 50_000,
      issueDate: isoDateOffset(-20),
      dueDate: isoDateOffset(-3),
    });

    const result = await sendReminderNowAction(
      { status: "idle" },
      sendReminderForm(document.id),
    );

    expect(result.status).toBe("success");

    const history = await listReminderHistory(businessId, document.id);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ offsetDays: null, manual: true, sentBy: "Fixture User" });

    const [row] = await db.select().from(documents).where(eq(documents.id, document.id));
    expect(row?.lastReminderSentAt).not.toBeNull();

    // A manual send does not block (or get blocked by) the automatic -3 rule.
    await setReminderSettings();
    const evalResult = await evaluateReminders(businessId);
    expect(evalResult).toEqual({ candidates: 1, sent: 1, alreadySent: 0 });
    expect(await listReminderHistory(businessId, document.id)).toHaveLength(2);
  });

  it("refuses a document that is not unpaid or overdue", async () => {
    const owner = await createUser({ role: "owner" });
    businessId = owner.businessId;
    await signInAs(owner.id);

    const client = await createClientWithEmail("client@fixtures.test");
    const document = await createDocument({
      status: "paid",
      clientId: client.id,
      totalMinor: 50_000,
      issueDate: isoDateOffset(-20),
      dueDate: isoDateOffset(-3),
    });

    const result = await sendReminderNowAction({ status: "idle" }, sendReminderForm(document.id));

    expect(result.status).toBe("error");
    expect(await listReminderHistory(businessId, document.id)).toHaveLength(0);
  });

  it("an accountant cannot send a reminder — send_document is not in their base grant", async () => {
    const accountant = await createUser({ role: "accountant" });
    businessId = accountant.businessId;
    await signInAs(accountant.id);

    const client = await createClientWithEmail("client@fixtures.test");
    const document = await createDocument({
      status: "overdue",
      clientId: client.id,
      totalMinor: 50_000,
      issueDate: isoDateOffset(-20),
      dueDate: isoDateOffset(-3),
    });

    const result = await sendReminderNowAction({ status: "idle" }, sendReminderForm(document.id));

    expect(result.status).toBe("error");
    expect(await listReminderHistory(businessId, document.id)).toHaveLength(0);
  });
});
