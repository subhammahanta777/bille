import { describe, expect, it, vi } from "vitest";

import { buildPaypalCheckoutUrl, verifyPaypalIpn } from "./paypal";

describe("buildPaypalCheckoutUrl", () => {
  it("points at PayPal's classic checkout with the merchant, amount and callbacks encoded", () => {
    const url = buildPaypalCheckoutUrl({
      businessEmail: "owner@example.com",
      itemName: "Invoice INV-0007",
      invoiceNumber: "INV-0007",
      amountMajor: "120.50",
      currency: "GBP",
      token: "sometoken",
      returnUrl: "https://app.test/pay/sometoken?paid=1",
      cancelUrl: "https://app.test/pay/sometoken",
      notifyUrl: "https://app.test/pay/sometoken/paypal-ipn",
    });
    const parsed = new URL(url);

    expect(parsed.origin + parsed.pathname).toBe("https://www.paypal.com/cgi-bin/webscr");
    expect(parsed.searchParams.get("cmd")).toBe("_xclick");
    expect(parsed.searchParams.get("business")).toBe("owner@example.com");
    expect(parsed.searchParams.get("amount")).toBe("120.50");
    expect(parsed.searchParams.get("currency_code")).toBe("GBP");
    expect(parsed.searchParams.get("custom")).toBe("sometoken");
    expect(parsed.searchParams.get("notify_url")).toBe("https://app.test/pay/sometoken/paypal-ipn");
  });
});

describe("verifyPaypalIpn", () => {
  it("reports verified and parses the posted fields when PayPal confirms", async () => {
    const fetchImpl = vi.fn(async () => new Response("VERIFIED"));

    const result = await verifyPaypalIpn(
      "payment_status=Completed&txn_id=abc123&mc_gross=120.50&mc_currency=GBP",
      fetchImpl as unknown as typeof fetch,
    );

    expect(result.verified).toBe(true);
    expect(result.fields).toEqual({
      payment_status: "Completed",
      txn_id: "abc123",
      mc_gross: "120.50",
      mc_currency: "GBP",
    });
    const [calledUrl, calledInit] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toContain("ipnpb.paypal.com");
    expect(calledInit).toMatchObject({ method: "POST" });
    expect(String(calledInit.body)).toMatch(/^cmd=_notify-validate&/);
  });

  it("reports not verified when PayPal says INVALID, without discarding the fields", async () => {
    const fetchImpl = vi.fn(async () => new Response("INVALID"));

    const result = await verifyPaypalIpn("payment_status=Completed&txn_id=fake", fetchImpl);

    expect(result.verified).toBe(false);
    expect(result.fields.txn_id).toBe("fake");
  });
});
