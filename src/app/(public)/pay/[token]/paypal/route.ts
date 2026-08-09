/**
 * `GET /pay/[token]/paypal` — redirects a client to PayPal's hosted checkout
 * for the exact balance due on the one document the token names.
 *
 * A redirect route rather than a link built straight into the page's HTML: the
 * amount and the merchant email are computed here, at click time, from the
 * database — never from anything a client's browser could have edited.
 */

import { DOCUMENT_TYPE_META } from "@/lib/documents/types";
import { toMajorString } from "@/lib/money/money";
import { resolvePublicDocument } from "@/lib/public-links/access";
import { getPublicPaymentOptions } from "@/lib/public-links/payment-options";
import { buildPaypalCheckoutUrl } from "@/lib/public-links/paypal";
import { env } from "@/env";

export const dynamic = "force-dynamic";

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export async function GET(
  _request: Request,
  context: RouteContext<"/pay/[token]/paypal">,
): Promise<Response> {
  const { token } = await context.params;
  const access = await resolvePublicDocument(token);
  if (!access) return notFound();

  const { view } = access.model;
  const typeMeta = DOCUMENT_TYPE_META[view.documentType];
  const options = await getPublicPaymentOptions(access.businessId);

  if (!options.paypal.configured || !options.paypal.email) return notFound();
  if (!typeMeta.billable || view.totals.balanceDue.amount <= 0) return notFound();

  const base = env.APP_URL.replace(/\/+$/, "");
  const checkoutUrl = buildPaypalCheckoutUrl({
    businessEmail: options.paypal.email,
    itemName: `${typeMeta.label} ${view.number ?? ""}`.trim(),
    invoiceNumber: view.number ?? access.documentId,
    amountMajor: toMajorString(view.totals.balanceDue),
    currency: view.currency,
    token,
    returnUrl: `${base}/pay/${token}?paid=1`,
    cancelUrl: `${base}/pay/${token}`,
    notifyUrl: `${base}/pay/${token}/paypal-ipn`,
  });

  return Response.redirect(checkoutUrl, 307);
}
