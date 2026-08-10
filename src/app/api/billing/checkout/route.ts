/**
 * `POST /api/billing/checkout` — start the $1/month upgrade.
 *
 * Owner-only, and absent entirely when billing is not configured (404, the same
 * shape as the Google routes): a button that leads nowhere is worse than no
 * button. On success it 303s the browser to Stripe's hosted checkout, so the
 * card details are entered on Stripe's page and never touch this app.
 */

import { getCurrentUser, hasRole } from "@/lib/auth";
import { env, billingEnabled } from "@/env";
import { createCheckoutSession } from "@/lib/billing/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export async function POST(): Promise<Response> {
  if (!billingEnabled()) return notFound();

  const user = await getCurrentUser();
  // Only an owner can change what the business pays for.
  if (!user || !hasRole(user, ["owner"])) return notFound();

  try {
    const url = await createCheckoutSession({
      businessId: user.businessId,
      customerEmail: user.email,
      successUrl: `${env.APP_URL}/settings/billing?upgraded=1`,
      cancelUrl: `${env.APP_URL}/pricing?cancelled=1`,
    });
    return Response.redirect(url, 303);
  } catch (error) {
    console.error("Stripe checkout failed", { businessId: user.businessId, error });
    return new Response("Checkout could not be started. Try again in a moment.", {
      status: 502,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
}
