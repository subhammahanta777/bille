/**
 * `src/lib/export/pdf.ts#buildDocumentRenderModel` against real Postgres.
 *
 * This is the "download PDF from the Exports page" render path — independent
 * of `src/lib/render/view.ts`'s `buildDocumentRenderModel`, which backs the
 * on-screen preview, email delivery and the recurring scheduler. §5.1.3
 * requires both to agree. Two things this path used to get wrong on its own:
 *
 *  - it hardcoded `signature: null` instead of resolving the document
 *    creator's name, so a theme with `showSignatureBlock: true` rendered a
 *    bare "Name" placeholder here while every other output showed
 *    "Name: <creator> · <role>";
 *  - it used `??` for `paymentInstructions`, so an empty-string (not null)
 *    value on the document passed straight through instead of falling back
 *    to the account default the way the canonical path does.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { documents, settings } from "@/db/schema";
import { buildDocumentRenderModel } from "@/lib/export/pdf";

import { signInAs } from "../support/auth";
import { createClient, createDocument, createUser } from "../support/fixtures";

describe("buildDocumentRenderModel (exports/pdf path)", () => {
  let ownerId: string;
  let ownerName: string;
  let clientId: string;
  let businessId: string;

  beforeEach(async () => {
    const owner = await createUser({ role: "owner", name: "Fixture Owner" });
    await signInAs(owner.id);
    ownerId = owner.id;
    ownerName = "Fixture Owner";
    businessId = owner.businessId;

    const client = await createClient({ businessId, currency: "GBP" });
    clientId = client.id;
  });

  it("resolves the signature from the document's creator, matching the canonical render path", async () => {
    const document = await createDocument({
      status: "unpaid",
      clientId,
      totalMinor: 10_000,
      issueDate: "2026-01-01",
      dueDate: "2026-02-01",
    });
    await db.update(documents).set({ createdByUserId: ownerId }).where(eq(documents.id, document.id));

    const model = await buildDocumentRenderModel(document.id);

    expect(model?.view.signature).toEqual({ name: ownerName, role: null });
  });

  it("signature is null when the document has no recorded creator", async () => {
    const document = await createDocument({
      status: "unpaid",
      clientId,
      totalMinor: 10_000,
      issueDate: "2026-01-01",
      dueDate: "2026-02-01",
    });

    const model = await buildDocumentRenderModel(document.id);

    expect(model?.view.signature).toBeNull();
  });

  it("an empty-string paymentInstructions on the document falls back to the account default, not a blank block", async () => {
    await db
      .insert(settings)
      .values({ businessId, paymentInstructions: "Pay via bank transfer within 14 days." })
      .onConflictDoUpdate({
        target: settings.businessId,
        set: { paymentInstructions: "Pay via bank transfer within 14 days." },
      });

    const document = await createDocument({
      status: "unpaid",
      clientId,
      totalMinor: 10_000,
      issueDate: "2026-01-01",
      dueDate: "2026-02-01",
    });
    await db.update(documents).set({ paymentInstructions: "" }).where(eq(documents.id, document.id));

    const model = await buildDocumentRenderModel(document.id);

    expect(model?.view.paymentInstructions).toBe("Pay via bank transfer within 14 days.");
  });

  it("a non-empty document paymentInstructions still wins over the account default", async () => {
    await db
      .insert(settings)
      .values({ businessId, paymentInstructions: "Account default." })
      .onConflictDoUpdate({ target: settings.businessId, set: { paymentInstructions: "Account default." } });

    const document = await createDocument({
      status: "unpaid",
      clientId,
      totalMinor: 10_000,
      issueDate: "2026-01-01",
      dueDate: "2026-02-01",
    });
    await db
      .update(documents)
      .set({ paymentInstructions: "Pay this specific invoice by wire." })
      .where(eq(documents.id, document.id));

    const model = await buildDocumentRenderModel(document.id);

    expect(model?.view.paymentInstructions).toBe("Pay this specific invoice by wire.");
  });
});
