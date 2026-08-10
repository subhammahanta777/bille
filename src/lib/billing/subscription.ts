import "server-only";

/**
 * What a verified Stripe webhook does to a business's plan.
 *
 * Kept apart from `stripe.ts` (which only talks to Stripe) and `plan.ts` (which
 * only reads the plan) because this is the one place that *writes* it, and the
 * write has to be idempotent: Stripe retries webhooks, and delivers them out of
 * order, so every handler here is a set-to-a-known-state, never an increment.
 */

import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { businesses } from "@/db/schema";

import type { StripeEvent } from "./stripe";

/** Upgrades a business, recording the Stripe ids so a later cancel can find it. */
async function activatePaid(
  businessId: string,
  ids: { customerId: string | null; subscriptionId: string | null },
): Promise<void> {
  await db
    .update(businesses)
    .set({
      plan: "paid",
      stripeCustomerId: ids.customerId,
      stripeSubscriptionId: ids.subscriptionId,
    })
    .where(eq(businesses.id, businessId));
}

/** Downgrades whichever business owns this Stripe customer. */
async function deactivateByCustomer(customerId: string): Promise<void> {
  await db
    .update(businesses)
    .set({ plan: "free", stripeSubscriptionId: null })
    .where(eq(businesses.stripeCustomerId, customerId));
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Applies a verified event. Unknown event types are ignored — Stripe sends many
 * an app never subscribed to, and a webhook endpoint that 500s on them just
 * invites retries. Returns quietly whether or not the event was one it acts on.
 */
export async function applyStripeEvent(event: StripeEvent): Promise<void> {
  const object = event.data.object;

  switch (event.type) {
    case "checkout.session.completed": {
      // The business id we set as `client_reference_id` when the session was
      // created — trusted because the event's signature has already been
      // verified, not because the browser sent it.
      const businessId = str(object.client_reference_id);
      if (!businessId) return;
      await activatePaid(businessId, {
        customerId: str(object.customer),
        subscriptionId: str(object.subscription),
      });
      return;
    }

    case "customer.subscription.deleted": {
      const customerId = str(object.customer);
      if (customerId) await deactivateByCustomer(customerId);
      return;
    }

    default:
      return;
  }
}
