/**
 * PayPal "Website Payments Standard" checkout, plus IPN verification.
 *
 * Deliberately the classic hosted-checkout flow, not the modern REST/Orders
 * API: the REST API needs a client id *and* client secret, and `settings`
 * stores neither — only `paypalEmail` (see the handoff notes for the schema
 * gap). Website Payments Standard needs only the merchant's PayPal email to
 * accept money, and its IPN callback needs no credential to verify at all —
 * PayPal echoes the notification back to itself over a plain POST and answers
 * "VERIFIED" or "INVALID". That combination is the one *real* payment
 * integration buildable from what this project is allowed to configure
 * without inventing a secret it was never given.
 */

const PAYPAL_CHECKOUT_URL = "https://www.paypal.com/cgi-bin/webscr";
const PAYPAL_IPN_VALIDATE_URL = "https://ipnpb.paypal.com/cgi-bin/webscr";

export interface PaypalCheckoutParams {
  /** The merchant's PayPal account — `settings.paypalEmail`. */
  businessEmail: string;
  itemName: string;
  invoiceNumber: string;
  /** Major units, e.g. "120.50" — `toMajorString()`, never a float. */
  amountMajor: string;
  currency: string;
  /** The public link token, echoed back on IPN as `custom`. */
  token: string;
  returnUrl: string;
  cancelUrl: string;
  notifyUrl: string;
}

/** Builds the redirect URL for "Pay with PayPal". Pure string building, no I/O. */
export function buildPaypalCheckoutUrl(params: PaypalCheckoutParams): string {
  const url = new URL(PAYPAL_CHECKOUT_URL);
  url.searchParams.set("cmd", "_xclick");
  url.searchParams.set("business", params.businessEmail);
  url.searchParams.set("item_name", params.itemName);
  url.searchParams.set("invoice", params.invoiceNumber);
  url.searchParams.set("amount", params.amountMajor);
  url.searchParams.set("currency_code", params.currency);
  url.searchParams.set("custom", params.token);
  url.searchParams.set("no_shipping", "1");
  url.searchParams.set("no_note", "1");
  url.searchParams.set("return", params.returnUrl);
  url.searchParams.set("cancel_return", params.cancelUrl);
  url.searchParams.set("notify_url", params.notifyUrl);
  return url.toString();
}

export interface PaypalIpnResult {
  verified: boolean;
  fields: Record<string, string>;
}

/**
 * Re-posts an IPN body back to PayPal, prefixed with `cmd=_notify-validate`,
 * and reports whether PayPal confirms it as genuine.
 *
 * `fetchImpl` is injectable so the decision logic — "VERIFIED" text in, `true`
 * out — is unit-testable without a live network call; production code leaves
 * it as the global `fetch`.
 */
export async function verifyPaypalIpn(
  rawBody: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PaypalIpnResult> {
  const fields = Object.fromEntries(new URLSearchParams(rawBody));

  const response = await fetchImpl(PAYPAL_IPN_VALIDATE_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `cmd=_notify-validate&${rawBody}`,
  });
  const text = await response.text();

  return { verified: text.trim() === "VERIFIED", fields };
}
