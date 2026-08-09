import "server-only";

/**
 * What a client sees on the payment step — read straight off the `settings`
 * row, never cached separately, so a change to "accepts PayPal" in Settings
 * takes effect on the client's very next request.
 *
 * No permission guard, matching `src/lib/render/view.ts`: the caller is an
 * anonymous client with a valid document token, not a signed-in user, so
 * there is no session for `requireUser()` to check. `src/lib/settings/queries
 * .ts#getSettings` cannot be reused here for exactly that reason.
 */

import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { settings } from "@/db/schema";

export interface PublicPaymentOptions {
  bankTransfer: boolean;
  cash: boolean;
  cheque: boolean;
  /**
   * Card is never processed online here — `settings` has no processor
   * credential field (see the handoff notes), and inventing one is off the
   * table. `instructions` is the manual fallback text, present only when the
   * business has both turned card on and written something for the client to
   * do about it.
   */
  card: { accepted: boolean; instructions: string | null };
  paypal: { accepted: boolean; configured: boolean; email: string | null };
}

export async function getPublicPaymentOptions(businessId: string): Promise<PublicPaymentOptions> {
  const [row] = await db.select().from(settings).where(eq(settings.businessId, businessId)).limit(1);

  return {
    bankTransfer: row?.acceptsBankTransfer ?? false,
    cash: row?.acceptsCash ?? false,
    cheque: row?.acceptsCheque ?? false,
    card: {
      accepted: row?.acceptsCard ?? false,
      instructions: row?.acceptsCard ? row.cardPaymentInstructions?.trim() || null : null,
    },
    paypal: {
      accepted: row?.acceptsPaypal ?? false,
      configured: Boolean(row?.acceptsPaypal && row.paypalEmail?.trim()),
      email: row?.paypalEmail?.trim() || null,
    },
  };
}
