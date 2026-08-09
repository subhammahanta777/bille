import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Card, TextLink } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/session";
import { hasAnyUser, resolveSetupGate } from "@/lib/accounts/setup";

import { OwnerForm } from "./owner-form";

export const metadata: Metadata = {
  title: "Set up Bille",
  description: "First-run setup.",
};

/**
 * `/setup`.
 *
 * `src/proxy.ts` lets this path through regardless of session state — it has
 * its own authorization logic, because "nobody is signed in yet" is exactly
 * the state the first step has to work in. `resolveSetupGate` is that logic;
 * see `@/lib/accounts/setup.ts` for why it is safe and `createOwnerAction` in
 * `@/lib/accounts/setup-actions.ts` for the transaction that actually
 * enforces the lock.
 */
export default async function SetupPage() {
  const [anyUserExists, currentUser] = await Promise.all([hasAnyUser(), getCurrentUser()]);
  const gate = resolveSetupGate(anyUserExists, currentUser);

  if (gate === "locked") {
    return (
      <>
        <Header />
        <Card padding="lg">
          <h2 className="mb-xs font-display text-body-strong text-ink">Setup already complete</h2>
          <p className="text-body text-ink-muted-80">
            This installation already has an owner account. If that is you, <TextLink href="/login">sign in</TextLink>{" "}
            instead. If it is not, this instance is not yours to configure.
          </p>
        </Card>
      </>
    );
  }

  if (gate === "wizard") {
    // Step 1 is done; the rest of the wizard lives at its own routes so each
    // step's page can fetch exactly the data it needs server-side.
    redirect("/setup/business");
  }

  return (
    <>
      <Header />
      <Card padding="lg">
        <h2 className="mb-md font-display text-body-strong text-ink">Create the owner account</h2>
        <OwnerForm />
      </Card>
    </>
  );
}

function Header() {
  return (
    <div className="mb-xl text-center">
      <h1 className="font-display text-display-md text-ink">Welcome to Bille</h1>
      <p className="mt-xxs text-body text-ink-muted-80">
        Let&apos;s get your business set up. This only runs once.
      </p>
    </div>
  );
}
