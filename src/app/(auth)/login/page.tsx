import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Card, TextLink, buttonClasses } from "@/components/ui";
import { GoogleIcon } from "@/components/google-icon";
import { googleSsoConfigured } from "@/env";
import { getSession } from "@/lib/auth";
import { safeRedirectTarget } from "@/lib/auth/login-schema";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Finvoyce.",
};

/**
 * The one message every OAuth failure gets.
 *
 * `/api/auth/google/callback` deliberately funnels a bad state, an expired
 * handshake, an unverified Google address and a refused consent all to the
 * same `?error=oauth`, because telling them apart out loud would answer "does
 * this email have an account here?" for anyone who asks. Wording that one
 * message here keeps that property instead of tempting a second, narrower one.
 */
const OAUTH_FAILURE_MESSAGE =
  "Could not sign in with Google. Try again, or sign in with your email and password.";

/**
 * `/login`.
 *
 * `src/proxy.ts` already bounces a confirmed session away from here, but this
 * page checks again: the proxy degrades to a shape-only cookie check when the
 * database is unreachable, and a page must never depend on a proxy having run.
 * The check is one cached call, so the duplicate costs nothing.
 */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, error } = await searchParams;
  const target = safeRedirectTarget(typeof next === "string" ? next : undefined);
  const googleEnabled = googleSsoConfigured();

  if (await getSession()) {
    redirect(target);
  }

  return (
    <>
      <div className="mb-xl text-center">
        <h1 className="font-display text-display-md text-ink">Finvoyce</h1>
        <p className="mt-xxs text-body text-ink-muted-80">
          Invoicing and business management.
        </p>
      </div>

      <Card padding="lg">
        <h2 className="mb-md font-display text-body-strong text-ink">Sign in</h2>

        {googleEnabled ? (
          <>
            {/*
              A plain anchor, not `ButtonLink`: `next/link` prefetches, and a
              prefetch of `/api/auth/google/start` would begin an OAuth
              handshake — and overwrite the handshake cookie of the one the
              visitor actually clicked — because a pointer passed over the
              button. `target` is the value `safeRedirectTarget` already
              sanitised for the password form, so both routes back into the app
              honour `?next=` identically.
            */}
            <a
              href={`/api/auth/google/start?next=${encodeURIComponent(target)}`}
              className={buttonClasses({ variant: "secondary", fullWidth: true })}
            >
              <GoogleIcon />
              Continue with Google
            </a>
            <p className="my-sm text-center text-caption text-ink-muted-48">or</p>
          </>
        ) : null}

        <LoginForm
          redirectTo={target}
          notice={error === "oauth" ? OAUTH_FAILURE_MESSAGE : undefined}
        />
      </Card>

      <p className="mt-lg text-center text-caption text-ink-muted-48">
        New here? <TextLink href="/setup">Create your business account</TextLink>.
      </p>

      <p className="mt-xs text-center text-caption text-ink-muted-48">
        Trouble signing in? <TextLink href="/forgot-password">Reset your password</TextLink>.
      </p>
    </>
  );
}
