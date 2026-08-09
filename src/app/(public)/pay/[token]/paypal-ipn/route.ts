/**
 * `POST /pay/[token]/paypal-ipn` — PayPal's own callback, not a browser.
 *
 * Always answers `200` once the body has been read: PayPal retries a
 * non-200 response for days, and there is nothing more useful it can be told
 * about a link that does not verify, does not resolve, or has already been
 * recorded. Nothing about the payload — the amount, the payer, the "it says
 * Completed" — is trusted until `verifyPaypalIpn` gets PayPal itself to
 * confirm the notification is genuine, and even then two more things are
 * checked before a payment is recorded: the receiving account matches
 * `settings.paypalEmail` (a VERIFIED IPN only proves PayPal sent it, not that
 * the money came to us), and `custom` — the token this checkout was built for
 * — matches the token in the URL PayPal posted back to. Without that second
 * check, a genuine paid IPN captured for one document could be replayed
 * against a *different* document's `paypal-ipn` URL and mark it paid too.
 */

import { resolvePublicDocument } from "@/lib/public-links/access";
import { getPublicPaymentOptions } from "@/lib/public-links/payment-options";
import { verifyPaypalIpn } from "@/lib/public-links/paypal";
import { recordVerifiedPayment } from "@/lib/public-links/payment";

export const dynamic = "force-dynamic";

const ok = () => new Response("ok", { status: 200 });

export async function POST(
  request: Request,
  context: RouteContext<"/pay/[token]/paypal-ipn">,
): Promise<Response> {
  const { token } = await context.params;
  const rawBody = await request.text();

  const access = await resolvePublicDocument(token);
  if (!access) return ok();

  const { verified, fields } = await verifyPaypalIpn(rawBody);
  if (!verified) return ok();
  if (fields.payment_status !== "Completed") return ok();
  // `custom` was set to this exact token when the checkout link was built —
  // this refuses a valid IPN for one document replayed against another's URL.
  if (fields.custom !== token) return ok();

  const options = await getPublicPaymentOptions(access.businessId);
  const receiver = (fields.business || fields.receiver_email || "").trim().toLowerCase();
  if (!options.paypal.email || receiver !== options.paypal.email.toLowerCase()) return ok();

  const { txn_id: txnId, mc_gross: grossAmount, mc_currency: currency } = fields;
  if (!txnId || !grossAmount || !currency) return ok();

  await recordVerifiedPayment({
    documentId: access.documentId,
    amountMajor: grossAmount,
    currency,
    reference: txnId,
    method: "paypal",
  });

  return ok();
}
