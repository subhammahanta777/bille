import type { Metadata } from "next";

import { isEmailVerified } from "@/lib/accounts/store";
import { requireUser } from "@/lib/auth";

import { ClaimRunner } from "./claim-runner";

export const metadata: Metadata = {
  title: "Finishing your invoice — Finvoyce",
  description: "Saving the invoice you built and handing you the PDF.",
};

export const dynamic = "force-dynamic";

/**
 * `/setup/claim` — the far side of the landing page's auth gate.
 *
 * WHY THIS LIVES UNDER `(setup)` AND NOT `(app)`. `(app)/layout.tsx` redirects
 * every signed-in user whose address is unconfirmed to `/verify-email`, and the
 * single most common way to arrive here is a password signup made thirty
 * seconds ago in `AuthGate` — which by definition has not opened the emailed
 * link yet. Inside `(app)`, the one page that exists to hand somebody their
 * invoice would bounce them away from it before a row was written, and the
 * draft would still be sitting in `localStorage` with nothing to explain why.
 * `(setup)` is outside that group for exactly this reason (see the layout
 * comment there about the wizard staying reachable while unconfirmed), and
 * `src/proxy.ts` lists `/setup` in `SELF_GATED_PATHS`, so nothing intercepts
 * this path in either direction. `requireUser()` below is this page's own gate,
 * which is the trade `SELF_GATED_PATHS` asks for.
 *
 * No app shell, deliberately: `(setup)/layout.tsx` is a centred parchment
 * column with no navigation, which is the right frame for a page whose whole
 * job is to finish one thing and then point somewhere.
 */
export default async function SetupClaimPage() {
  /*
   * Signed out — a bookmarked link, or a session that expired between the form
   * and the redirect — goes to `/login`. Nothing is lost: the draft lives in
   * `localStorage`, not in this URL, so coming back afterwards claims the same
   * invoice under the same `claimId`.
   */
  const user = await requireUser();

  /*
   * Which "next step" the confirmation offers is **observed here, not taken on
   * trust from the URL**. `/dashboard` sits behind the `(app)` verification
   * gate, so pointing an unconfirmed account at it recreates the bounce this
   * page's location exists to avoid — and a query parameter saying "I am a
   * verified Google signup" is a string anyone can type. `/setup/done` answers
   * the same question the same way, from the same helper.
   */
  const verified = await isEmailVerified(user.id, user.email);

  return <ClaimRunner verified={verified} />;
}
