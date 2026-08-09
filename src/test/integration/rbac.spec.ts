/**
 * RBAC enforced at the data layer, not just hidden behind a button.
 * `inviteMemberAction` and `recordPaymentAction` both open with
 * `requirePermission(...)` before touching a row (`src/lib/auth/rbac.ts`), so
 * a `team_member` calling either directly — as a hand-crafted POST would —
 * must be refused, and refused *before* any write happens, never merely
 * discouraged by UI.
 */
import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db } from "@/db/client";
import { documents, payments, users } from "@/db/schema";
import { recordPaymentAction } from "@/lib/documents/actions";
import { emptyPaymentFormState } from "@/lib/documents/schema";
import { todayIso } from "@/lib/documents/types";
import { isEmailVerified } from "@/lib/accounts/store";
import { inviteMemberAction } from "@/lib/team/actions";
import { emptyTeamFormState } from "@/lib/team/schema";

import { signInAs } from "../support/auth";
import { createClient, createDocument, createUser } from "../support/fixtures";

function inviteForm(): FormData {
  const form = new FormData();
  form.set("name", "New Hire");
  form.set("email", "new-hire@fixtures.test");
  form.set("role", "team_member");
  form.set("password", "correct-horse-battery-staple");
  return form;
}

async function userCount(): Promise<number> {
  const [row] = await db.select({ value: count() }).from(users);
  return row?.value ?? 0;
}

describe("RBAC refusals at the data layer", () => {
  it("a team_member cannot invite a team member — manage_team is owner-only, ungrantable", async () => {
    const teamMember = await createUser({ role: "team_member" });
    await signInAs(teamMember.id);

    const before = await userCount();
    const result = await inviteMemberAction(emptyTeamFormState, inviteForm());

    expect(result.status).toBe("error");
    expect(result.message).toMatch(/only the owner/i);
    // The refusal happened before any row was written — not after, and not
    // merely reported while quietly succeeding.
    expect(await userCount()).toBe(before);
  });

  it("control: the same call succeeds for an owner", async () => {
    const owner = await createUser({ role: "owner" });
    await signInAs(owner.id);

    const before = await userCount();
    const result = await inviteMemberAction(emptyTeamFormState, inviteForm());

    expect(result.status).toBe("success");
    expect(await userCount()).toBe(before + 1);
    const [created] = await db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.email, "new-hire@fixtures.test"));
    expect(created && (await isEmailVerified(created.id, created.email))).toBe(true);
  });

  it("a team_member cannot record a payment — manage_payments is not in their base grant", async () => {
    const teamMember = await createUser({ role: "team_member" });
    await signInAs(teamMember.id);

    const client = await createClient({ currency: "GBP" });
    const document = await createDocument({
      status: "unpaid",
      clientId: client.id,
      totalMinor: 10_000,
      issueDate: todayIso(),
      dueDate: "2099-01-01",
    });

    const form = new FormData();
    form.set("documentId", document.id);
    form.set("amount", "50.00");
    form.set("paidAt", todayIso());
    form.set("method", "bank_transfer");

    const result = await recordPaymentAction(emptyPaymentFormState, form);

    expect(result.status).toBe("error");
    expect(result.message).toMatch(/cannot record payments/i);

    const [{ value: paymentCount }] = await db
      .select({ value: count() })
      .from(payments)
      .where(eq(payments.documentId, document.id));
    expect(paymentCount).toBe(0);

    const [row] = await db
      .select({ status: documents.status })
      .from(documents)
      .where(eq(documents.id, document.id));
    expect(row?.status).toBe("unpaid"); // untouched
  });

  it("a team_member with an explicit owner-granted override still cannot manage_team (deny-only surface)", async () => {
    // manage_team has no OVERRIDE_KEYS entry at all (src/lib/auth/permissions.ts)
    // — it is not one of the things a team_member's permissions JSON can grant,
    // no matter what an owner sets. Model the JSON as best it can be abused and
    // confirm it still refuses.
    const teamMember = await createUser({
      role: "team_member",
      permissions: {
        documentsCreate: true,
        documentsEdit: true,
        documentsDelete: true,
        paymentsManage: true,
        settingsManage: true,
      },
    });
    await signInAs(teamMember.id);

    const result = await inviteMemberAction(emptyTeamFormState, inviteForm());
    expect(result.status).toBe("error");
  });
});
