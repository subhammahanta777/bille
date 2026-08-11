import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Card, TextLink } from "@/components/ui";
import { buttonClasses } from "@/components/ui/button-classes";
import { GoogleIcon } from "@/components/google-icon";
import { googleSsoConfigured } from "@/env";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveSetupGate } from "@/lib/accounts/setup";

import { OwnerForm } from "./owner-form";

export const metadata: Metadata = {
  title: "Set up",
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

        {googleSsoConfigured() ? (
          <>
            {/*
              The same plain anchor the sign-in page uses, for the same reason:
              `next/link` prefetches, and prefetching `/api/auth/google/start`
              would begin an OAuth handshake merely because a pointer crossed
              the button.

              It belongs here because offering "Continue with Google" to sign
              in and withholding it from sign-up promises an account someone
              cannot actually create that way.
            */}
            <a
              href="/api/auth/google/start?next=%2Fsetup%2Fbusiness"
              className={buttonClasses({ variant: "secondary", fullWidth: true })}
            >
              <GoogleIcon />
              Continue with Google
            </a>
            <p className="my-sm text-center text-caption text-ink-muted-48">or</p>
          </>
        ) : null}

        <OwnerForm />
      </Card>

      {/*
        Next to the control that does it, not buried in a footer. Someone
        creating an account is agreeing to something, and the page did not say
        what or link to it.
      */}
      <p className="mt-md text-center text-caption text-ink-muted-48">
        By creating an account you agree to the{" "}
        <TextLink href="/terms">Terms of Service</TextLink> and acknowledge the{" "}
        <TextLink href="/privacy">Privacy Policy</TextLink>.
      </p>

      <p className="mt-lg text-center text-caption text-ink-muted-48">
        Already have an account? <TextLink href="/login">Sign in</TextLink>.
      </p>
    </>
  );
}

function Header() {
  // No wordmark here — the layout owns it, and rendering a second one meant
  // two brand headings on the page, the lower of which still said "Finvoyce".
  return (
    <div className="mb-xl text-center">
      <p className="text-body text-ink-muted-80">Let&apos;s get your business set up.</p>
    </div>
  );
}
