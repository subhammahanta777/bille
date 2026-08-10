/**
 * `POST /api/billing/webhook` — Stripe's subscription events.
 *
 * The body is read as raw text and verified against the signature header before
 * anything is parsed or acted on (`verifyStripeWebhook`); an unverifiable
 * request gets a flat 400 and changes nothing. When billing is not configured
 * the endpoint is absent (404), the same as the checkout route.
 *
 * Answers 200 even for event types it ignores: a webhook endpoint that errors
 * on the many events Stripe sends but this app never subscribed to only earns
 * itself a retry storm.
 */

import { billingEnabled } from "@/env";
import { verifyStripeWebhook } from "@/lib/billing/stripe";
import { applyStripeEvent } from "@/lib/billing/subscription";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (!billingEnabled()) {
    return new Response("Not found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const rawBody = await request.text();
  const event = verifyStripeWebhook(rawBody, request.headers.get("stripe-signature"));
  if (!event) {
    return new Response("Signature verification failed.", {
      status: 400,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  try {
    await applyStripeEvent(event);
  } catch (error) {
    // The event was genuine; applying it failed. Answer 500 so Stripe retries
    // rather than dropping a real upgrade on the floor.
    console.error("Stripe event handling failed", { type: event.type, error });
    return new Response("Handler error.", { status: 500 });
  }

  return new Response(null, { status: 200 });
}
