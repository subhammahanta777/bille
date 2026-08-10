import "server-only";

/**
 * Stripe, hand-rolled over `fetch` and `node:crypto` — the same call the Xero
 * and Google integrations make, and for the same reason: a whole SDK for two
 * requests (create a Checkout Session, verify a webhook signature) is a
 * dependency this codebase does not need to carry, and doing it by hand keeps
 * every Stripe call behind `billingEnabled()` with nothing loaded at import
 * time. Without keys, none of this runs.
 *
 * Two entry points:
 *  - `createCheckoutSession` starts the hosted $1/month subscription checkout,
 *    tagging the session with the business id so the webhook can find its way
 *    back to the right tenant with no lookup table.
 *  - `verifyStripeWebhook` authenticates the webhook the way Stripe documents:
 *    HMAC-SHA256 over `timestamp.rawBody`, compared in constant time, inside a
 *    freshness window so a captured payload cannot be replayed indefinitely.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

import { env } from "@/env";

const STRIPE_API = "https://api.stripe.com/v1";

/** Stripe rejects a signature whose timestamp is older than this. */
const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

function secretKey(): string {
  const key = env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe is not configured.");
  return key;
}

export interface CheckoutSessionInput {
  businessId: string;
  customerEmail: string | null;
  successUrl: string;
  cancelUrl: string;
}

/**
 * A hosted Checkout Session for the recurring $1 plan. Returns the URL to send
 * the browser to. `client_reference_id` carries the business id through Stripe
 * and back out in the webhook, so a completed checkout maps to a tenant without
 * trusting anything the browser round-tripped.
 */
export async function createCheckoutSession(input: CheckoutSessionInput): Promise<string> {
  const priceId = env.STRIPE_PRICE_ID;
  if (!priceId) throw new Error("Stripe is not configured.");

  const body = new URLSearchParams({
    mode: "subscription",
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": "1",
    client_reference_id: input.businessId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    // Idempotency across the subscription's lifetime: Stripe attaches this to
    // the customer it creates, so the webhook and any later reconciliation can
    // match a customer back to the business without a second store.
    "subscription_data[metadata][businessId]": input.businessId,
    "metadata[businessId]": input.businessId,
  });
  if (input.customerEmail) body.set("customer_email", input.customerEmail);

  const response = await fetch(`${STRIPE_API}/checkout/sessions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${secretKey()}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Stripe checkout session failed (${response.status}): ${detail.slice(0, 300)}`);
  }

  const session = (await response.json()) as { url?: string };
  if (!session.url) throw new Error("Stripe returned a checkout session with no URL.");
  return session.url;
}

/** The slice of a Stripe event this app acts on. */
export interface StripeEvent {
  type: string;
  data: { object: Record<string, unknown> };
}

/**
 * Verifies a webhook and returns its parsed event, or `null` for anything that
 * does not authenticate — a wrong signature, a stale timestamp, a malformed
 * header, or a body that has been altered by a byte. The caller answers 400 on
 * null and never acts on an event it could not prove came from Stripe.
 *
 * `rawBody` must be the exact bytes received; a re-serialized JSON object will
 * not match the signature, which is why the route reads `request.text()` and
 * passes it here unparsed.
 */
export function verifyStripeWebhook(
  rawBody: string,
  signatureHeader: string | null,
  now: number = Date.now(),
): StripeEvent | null {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !signatureHeader) return null;

  const parts = Object.fromEntries(
    signatureHeader.split(",").map((pair) => {
      const [k, v] = pair.split("=");
      return [k?.trim() ?? "", v?.trim() ?? ""];
    }),
  );

  const timestamp = Number(parts.t);
  const provided = parts.v1;
  if (!Number.isFinite(timestamp) || !provided) return null;

  if (Math.abs(now / 1000 - timestamp) > WEBHOOK_TOLERANCE_SECONDS) return null;

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");

  // Constant-time, and length-guarded because `timingSafeEqual` throws on a
  // length mismatch — a short signature must fail, not crash the handler.
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    return JSON.parse(rawBody) as StripeEvent;
  } catch {
    return null;
  }
}
