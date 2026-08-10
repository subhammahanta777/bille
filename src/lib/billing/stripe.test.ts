import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { WEBHOOK_SECRET } = vi.hoisted(() => ({ WEBHOOK_SECRET: "whsec_test_secret" }));

// Only the webhook verifier is under test — it is pure crypto over the raw body
// and reads just the webhook secret. Stub `@/env` so importing the module opens
// no config and no Postgres.
vi.mock("@/env", () => ({
  env: { STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET, STRIPE_SECRET_KEY: "sk", STRIPE_PRICE_ID: "price" },
  billingEnabled: () => true,
}));

import { verifyStripeWebhook } from "./stripe";

/** Signs a body exactly as Stripe does: HMAC-SHA256 over `t.rawBody`. */
function sign(rawBody: string, timestampSec: number, secret = WEBHOOK_SECRET): string {
  const v1 = createHmac("sha256", secret).update(`${timestampSec}.${rawBody}`).digest("hex");
  return `t=${timestampSec},v1=${v1}`;
}

describe("verifyStripeWebhook", () => {
  const now = 1_700_000_000_000; // fixed clock, so the freshness window is deterministic
  const nowSec = Math.floor(now / 1000);
  const body = JSON.stringify({ type: "checkout.session.completed", data: { object: {} } });

  it("accepts a correctly signed, fresh payload and returns the parsed event", () => {
    const event = verifyStripeWebhook(body, sign(body, nowSec), now);
    expect(event?.type).toBe("checkout.session.completed");
  });

  it("rejects a tampered body under a signature that was valid for the original", () => {
    const header = sign(body, nowSec);
    const tampered = body.replace("completed", "expired");
    expect(verifyStripeWebhook(tampered, header, now)).toBeNull();
  });

  it("rejects a signature made with the wrong secret", () => {
    expect(verifyStripeWebhook(body, sign(body, nowSec, "whsec_wrong"), now)).toBeNull();
  });

  it("rejects a stale timestamp outside the tolerance window", () => {
    const stale = nowSec - 10 * 60; // ten minutes old
    expect(verifyStripeWebhook(body, sign(body, stale), now)).toBeNull();
  });

  it("rejects a missing or malformed signature header", () => {
    expect(verifyStripeWebhook(body, null, now)).toBeNull();
    expect(verifyStripeWebhook(body, "garbage", now)).toBeNull();
    expect(verifyStripeWebhook(body, `t=${nowSec}`, now)).toBeNull();
  });

  it("does not throw when the signature length differs from the expected digest", () => {
    // `timingSafeEqual` throws on unequal lengths; the guard must catch that.
    expect(() => verifyStripeWebhook(body, `t=${nowSec},v1=abc`, now)).not.toThrow();
    expect(verifyStripeWebhook(body, `t=${nowSec},v1=abc`, now)).toBeNull();
  });
});
