import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Card, TextLink } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveSetupGate } from "@/lib/accounts/setup";

import { OwnerForm } from "./owner-form";

export const metadata: Metadata = {
  title: "Set up Finvoyce",
  description: "Create your business.",
};

/**
 * `/setup`.
 *
 * `src/proxy.ts` lets this path through regardless of session state — it has
 * its own authorization logic, because a signed-out visitor signing up a
 * brand-new business is exactly the state step 1 has to work in.
 * `resolveSetupGate` is that logic; see `@/lib/accounts/setup.ts` for the
 * database-backed half and `createOwnerAction` in
 * `@/lib/accounts/setup-actions.ts` for the transaction that creates each new
 * business (self-serve signup: any number of businesses, gated only by
 * per-email uniqueness, not by whether another business already exists).
 */
export default async function SetupPage() {
  const currentUser = await getCurrentUser();
  const gate = resolveSetupGate(currentUser);

  if (gate === "wizard") {
    // Step 1 is done; the rest of the wizard lives at its own routes so each
    // step's page can fetch exactly the data it needs server-side.
    redirect("/setup/business");
  }

  return (
    <>
      <Header />
      <Card padding="lg">
        <h2 className="mb-md font-display text-body-strong text-ink">Create your account</h2>
        <OwnerForm />
      </Card>

      <p className="mt-lg text-center text-caption text-ink-muted-48">
        Already have an account? <TextLink href="/login">Sign in</TextLink>.
      </p>
    </>
  );
}

function Header() {
  return (
    <div className="mb-xl text-center">
      <h1 className="font-display text-display-md text-ink">Welcome to Finvoyce</h1>
      <p className="mt-xxs text-body text-ink-muted-80">Let&apos;s get your business set up.</p>
    </div>
  );
}
