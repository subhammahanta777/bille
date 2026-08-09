import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * `evaluateReminders` orchestrates four collaborators (settings, candidates,
 * the dedup log, and the email queue); each already has — or will have — its
 * own focused tests, so this file mocks all four and asserts only on the
 * orchestration: which rule fires, in what order, and — the double-send case
 * the task brief calls out by name — that a rule already on record for a
 * document is never queued again.
 */

const state = vi.hoisted(() => ({
  readSettingsRow: vi.fn(),
  queueEmail: vi.fn(),
  listReminderCandidates: vi.fn(),
  reminderAlreadySent: vi.fn(),
  recordReminderSent: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({ env: { APP_URL: "http://localhost:3000" } }));
vi.mock("@/lib/email/settings-read", () => ({ readSettingsRow: state.readSettingsRow }));
vi.mock("@/lib/email/queue", () => ({ queueEmail: state.queueEmail }));
vi.mock("./candidates", () => ({ listReminderCandidates: state.listReminderCandidates }));
vi.mock("./log", () => ({
  reminderAlreadySent: state.reminderAlreadySent,
  recordReminderSent: state.recordReminderSent,
}));

afterEach(() => {
  vi.clearAllMocks();
});

const CANDIDATE = {
  id: "11111111-1111-1111-1111-111111111111",
  number: "INV-26-001",
  currency: "GBP",
  dueDate: "2026-08-06", // 3 days before "today" below
  amountDue: { amount: 120_000, currency: "GBP" },
  clientName: "Acme Ltd",
  clientContact: "Jamie Rowe",
  clientEmail: "jamie@acme.test",
};

const SETTINGS_ROW = {
  remindersEnabled: true,
  reminderRules: [
    { offsetDays: -3, enabled: true },
    { offsetDays: 7, enabled: true },
    { offsetDays: 1, enabled: false }, // disabled — must never fire
  ],
  reminderSubjectTemplate: null,
  reminderBodyTemplate: "Hi {{clientContact}}, {{number}} for {{total}} was due {{dueDate}}.",
  businessName: "Rowe Studio",
  defaultLocale: "en-GB",
  paymentInstructions: "Pay by bank transfer.",
};

const TODAY = "2026-08-09"; // 3 days after the due date above
const BUSINESS_ID = "22222222-2222-2222-2222-222222222222";

describe("evaluateReminders", () => {
  it("does nothing when reminders are disabled", async () => {
    state.readSettingsRow.mockResolvedValue({ ...SETTINGS_ROW, remindersEnabled: false });
    const { evaluateReminders } = await import("./evaluate");

    const result = await evaluateReminders(BUSINESS_ID, TODAY);

    expect(result).toEqual({ candidates: 0, sent: 0, alreadySent: 0 });
    expect(state.listReminderCandidates).not.toHaveBeenCalled();
  });

  it("does nothing when no rule is enabled", async () => {
    state.readSettingsRow.mockResolvedValue({
      ...SETTINGS_ROW,
      reminderRules: [{ offsetDays: -3, enabled: false }],
    });
    const { evaluateReminders } = await import("./evaluate");

    const result = await evaluateReminders(BUSINESS_ID, TODAY);

    expect(result).toEqual({ candidates: 0, sent: 0, alreadySent: 0 });
  });

  it("queues one reminder per due, enabled rule and records each", async () => {
    state.readSettingsRow.mockResolvedValue(SETTINGS_ROW);
    state.listReminderCandidates.mockResolvedValue([CANDIDATE]);
    state.reminderAlreadySent.mockResolvedValue(false);
    state.queueEmail.mockResolvedValue({ status: "queued", jobId: "1", error: null });

    const { evaluateReminders } = await import("./evaluate");
    const result = await evaluateReminders(BUSINESS_ID, TODAY);

    // diffDays = daysBetween(2026-08-06, 2026-08-09) = 3.
    // Rule -3 (3 >= -3) fires. Rule 7 (3 >= 7 is false) does not. Rule 1 is disabled.
    expect(result).toEqual({ candidates: 1, sent: 1, alreadySent: 0 });
    expect(state.queueEmail).toHaveBeenCalledTimes(1);
    expect(state.queueEmail).toHaveBeenCalledWith(
      "payment_reminder",
      { address: "jamie@acme.test", name: "Jamie Rowe" },
      expect.objectContaining({
        documentNumber: "INV-26-001",
        daysOverdue: 3,
        message: "Hi Jamie Rowe, INV-26-001 for £1,200.00 was due 6 Aug 2026.",
      }),
      { businessId: BUSINESS_ID, entityType: "documents", entityId: CANDIDATE.id },
    );
    expect(state.recordReminderSent).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: CANDIDATE.id, rule: { offsetDays: -3, enabled: true }, actorId: null }),
    );
  });

  it("the double-send case: a rule already on record for this document is never queued again", async () => {
    state.readSettingsRow.mockResolvedValue(SETTINGS_ROW);
    state.listReminderCandidates.mockResolvedValue([CANDIDATE]);
    // Simulates a second run of the evaluator on the same day (or a rerun
    // after a crash): the dedup record from the first run is already there.
    state.reminderAlreadySent.mockResolvedValue(true);

    const { evaluateReminders } = await import("./evaluate");
    const result = await evaluateReminders(BUSINESS_ID, TODAY);

    expect(result).toEqual({ candidates: 1, sent: 0, alreadySent: 1 });
    expect(state.queueEmail).not.toHaveBeenCalled();
    expect(state.recordReminderSent).not.toHaveBeenCalled();
  });

  it("does not record a failed delivery as sent, so a later run can retry it", async () => {
    state.readSettingsRow.mockResolvedValue(SETTINGS_ROW);
    state.listReminderCandidates.mockResolvedValue([CANDIDATE]);
    state.reminderAlreadySent.mockResolvedValue(false);
    state.queueEmail.mockResolvedValue({ status: "failed", jobId: null, error: "SMTP unavailable" });

    const { evaluateReminders } = await import("./evaluate");
    const result = await evaluateReminders(BUSINESS_ID, TODAY);

    expect(result).toEqual({ candidates: 1, sent: 0, alreadySent: 0 });
    expect(state.recordReminderSent).not.toHaveBeenCalled();
  });

  it("catches up every rule whose offset has passed once the job runs, not only the one for exactly today", async () => {
    // Job did not run for a while; today is 20 days past the due date, so both
    // the -3 and the +7 rule are due in the same pass.
    state.readSettingsRow.mockResolvedValue(SETTINGS_ROW);
    state.listReminderCandidates.mockResolvedValue([CANDIDATE]);
    state.reminderAlreadySent.mockResolvedValue(false);
    state.queueEmail.mockResolvedValue({ status: "queued", jobId: "1", error: null });

    const { evaluateReminders } = await import("./evaluate");
    const result = await evaluateReminders(BUSINESS_ID, "2026-08-26");

    expect(result).toEqual({ candidates: 1, sent: 2, alreadySent: 0 });
    expect(state.queueEmail).toHaveBeenCalledTimes(2);
  });
});
