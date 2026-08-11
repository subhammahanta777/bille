/**
 * The durable email outbox (`@/lib/email/queue`).
 *
 * This is what replaced BullMQ's retry policy, and it carries the same
 * promise the queue did: **a transient SMTP outage must not lose an invoice.**
 * That promise is the whole reason the table exists, so it gets a real test
 * against a real database rather than a mocked `db`.
 *
 * `sendEmail` is the one collaborator that is mocked — the point of these
 * tests is what happens *around* a failing send, and a test that needed a
 * genuinely broken mail server to prove it would be untestable.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendEmail = vi.hoisted(() => vi.fn());
vi.mock("@/lib/email/send", () => ({ sendEmail }));

import { db } from "@/db/client";
import { emailOutbox } from "@/db/schema";
import { drainEmailOutbox, queueEmail } from "@/lib/email/queue";

import { createBusiness } from "../support/fixtures";

/** A payload that satisfies the `security_notice` template's schema. */
const RECIPIENT = { address: "owner@example.com", name: "Owner" };
const DATA = {
  name: "Owner",
  headline: "New sign-in to your account",
  detail: "Someone signed in from a device we have not seen before.",
  occurredAt: "2026-08-11T09:00:00Z",
  deviceLabel: "Chrome on macOS",
  ipAddress: "203.0.113.9",
  actionUrl: null,
  actionLabel: null,
};

/** `SendEmailOptions.businessId` is required — every business sends as itself. */
let businessId: string;

async function allRows() {
  return db.select().from(emailOutbox);
}

/** Make every due row due *now*, so a drain picks it up without waiting out the backoff. */
async function makeAllDue(): Promise<void> {
  await db.update(emailOutbox).set({ nextAttemptAt: new Date(Date.now() - 1000) });
}

describe("email outbox", () => {
  beforeEach(async () => {
    await db.delete(emailOutbox);
    sendEmail.mockReset();
    businessId = (await createBusiness()).id;
  });

  afterEach(async () => {
    await db.delete(emailOutbox);
  });

  it("writes nothing when the send succeeds", async () => {
    sendEmail.mockResolvedValue({ status: "sent", error: null, subject: "Test notice" });

    const result = await queueEmail("security_notice", RECIPIENT, DATA, { businessId });

    expect(result.status).toBe("sent");
    expect(await allRows()).toHaveLength(0);
  });

  it("parks a failed send instead of reporting it lost", async () => {
    sendEmail.mockResolvedValue({ status: "failed", error: "SMTP unavailable", subject: "x" });

    const result = await queueEmail("security_notice", RECIPIENT, DATA, { businessId });

    // Not "failed": the message is durably recorded and will be retried, so
    // telling the caller it failed would be a lie that surfaces a scary error
    // to a user whose email is in fact still on its way.
    expect(result.status).toBe("queued");

    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.attempts).toBe(1);
    expect(rows[0]?.lastError).toBe("SMTP unavailable");
  });

  it("parks a send that throws, not just one that reports failure", async () => {
    sendEmail.mockRejectedValue(new Error("getaddrinfo ENOTFOUND smtp.example.com"));

    const result = await queueEmail("security_notice", RECIPIENT, DATA, { businessId });

    expect(result.status).toBe("queued");
    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.lastError).toContain("ENOTFOUND");
  });

  it("delivers a parked message on a later drain and removes the row", async () => {
    sendEmail.mockResolvedValueOnce({ status: "failed", error: "SMTP down", subject: "x" });
    await queueEmail("security_notice", RECIPIENT, DATA, { businessId });
    await makeAllDue();

    // The mail server came back.
    sendEmail.mockResolvedValue({ status: "sent", error: null, subject: "x" });
    const drain = await drainEmailOutbox();

    expect(drain).toMatchObject({ attempted: 1, sent: 1, failed: 0, abandoned: 0 });
    expect(await allRows()).toHaveLength(0);
  });

  it("round-trips the payload intact through the database", async () => {
    sendEmail.mockResolvedValueOnce({ status: "failed", error: "SMTP down", subject: "x" });
    await queueEmail("security_notice", RECIPIENT, DATA, { businessId, entityType: "users" });
    await makeAllDue();

    sendEmail.mockResolvedValue({ status: "sent", error: null, subject: "x" });
    await drainEmailOutbox();

    // The retry must reconstruct the same call the original send made —
    // a payload that survives JSON but arrives reshaped would deliver a
    // broken email rather than the one that was queued.
    const retry = sendEmail.mock.calls.at(-1);
    expect(retry?.[0]).toBe("security_notice");
    expect(retry?.[1]).toEqual(RECIPIENT);
    expect(retry?.[2]).toMatchObject(DATA);
    expect(retry?.[3]).toMatchObject({ entityType: "users" });
  });

  it("backs off rather than retrying a still-failing message on the same tick", async () => {
    sendEmail.mockResolvedValue({ status: "failed", error: "still down", subject: "x" });
    await queueEmail("security_notice", RECIPIENT, DATA, { businessId });
    await makeAllDue();

    const drain = await drainEmailOutbox();

    expect(drain).toMatchObject({ attempted: 1, sent: 0, failed: 1 });
    const [row] = await allRows();
    expect(row?.attempts).toBe(2);
    // Pushed into the future — a second drain right now must not touch it.
    expect(row?.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect((await drainEmailOutbox()).attempted).toBe(0);
  });

  it("abandons a message after the attempt ceiling instead of retrying forever", async () => {
    sendEmail.mockResolvedValue({ status: "failed", error: "permanently broken", subject: "x" });
    await queueEmail("security_notice", RECIPIENT, DATA, { businessId });

    // Drain repeatedly, forcing each row due again, until it gives up.
    for (let i = 0; i < 10; i++) {
      await makeAllDue();
      const drain = await drainEmailOutbox();
      if (drain.abandoned > 0) break;
    }

    const [row] = await allRows();
    // Kept for an operator to find, but parked far enough out that no future
    // drain picks it up.
    expect(row).toBeDefined();
    expect(row!.attempts).toBeGreaterThanOrEqual(5);
    expect(row!.nextAttemptAt.getFullYear()).toBeGreaterThan(3000);

    await makeAllDue();
    // Only reachable because the test forced it due — proves the row is not
    // silently deleted, and that a normal drain would skip it.
    expect((await drainEmailOutbox()).attempted).toBe(1);
  });

  it("does not send the same message twice when two drains overlap", async () => {
    sendEmail.mockResolvedValueOnce({ status: "failed", error: "SMTP down", subject: "x" });
    await queueEmail("security_notice", RECIPIENT, DATA, { businessId });
    await makeAllDue();

    sendEmail.mockResolvedValue({ status: "sent", error: null, subject: "x" });

    // A manual trigger racing the schedule. `for update skip locked` means the
    // loser claims nothing rather than duplicating the send.
    const [a, b] = await Promise.all([drainEmailOutbox(), drainEmailOutbox()]);

    expect(a.sent + b.sent).toBe(1);
    expect(a.attempted + b.attempted).toBe(1);
    expect(await allRows()).toHaveLength(0);
  });
});
