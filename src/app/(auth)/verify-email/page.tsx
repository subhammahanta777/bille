import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Card } from "@/components/ui";
import { isEmailVerified } from "@/lib/accounts/store";
import { getSession } from "@/lib/auth/session";

import { ResendVerificationForm, SignOutButton } from "./resend-form";

export const metadata: Metadata = {
  title: "Confirm your email address",
  description: "Confirm your email address to finish setting up your account.",
};

export const dynamic = "force-dynamic";

/**
 * `/verify-email` — where `(app)/layout.tsx` sends a signed-in user whose
 * address has not been confirmed.
 *
 * Distinct from `/verify/[token]`, which is the emailed link itself: this page
 * carries no token, only the explanation and a way to ask for another message.
 * It lives outside the `(app)` group on purpose — inside it, the gate that
 * redirects here would redirect this page to itself.
 *
 * The already-verified case bounces to the dashboard rather than rendering a
 * dead end, which is what a user sees if they confirm in a second tab and then
 * reload this one.
 */
export default async function VerifyEmailPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (await isEmailVerified(session.user.id, session.user.email)) redirect("/dashboard");

  return (
    <>
      <div className="mb-xl text-center">
        <h1 className="font-display text-display-md text-ink">Finvoyce</h1>
      </div>

      <Card padding="lg">
        <h2 className="mb-xxs font-display text-body-strong text-ink">Confirm your email address</h2>
        <p className="mb-md text-body text-ink-muted-80">
          Open the confirmation link for <strong className="text-ink">{session.user.email}</strong> to unlock
          the rest of Finvoyce.
        </p>
        <p className="mb-md text-caption text-ink-muted-80">
          Nothing in your inbox? Check the spam folder first, then send a fresh link below.
        </p>
        <ResendVerificationForm />
      </Card>

      <div className="mt-lg flex flex-col items-center gap-xs">
        <SignOutButton />
        <p className="text-center text-caption text-ink-muted-48">
          Wrong address, or not you? Sign out and sign in as someone else.
        </p>
      </div>
    </>
  );
}
