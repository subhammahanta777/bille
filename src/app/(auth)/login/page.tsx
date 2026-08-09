import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Card, TextLink } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { safeRedirectTarget } from "@/lib/auth/login-schema";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Bille.",
};

/**
 * `/login`.
 *
 * `src/proxy.ts` already bounces a confirmed session away from here, but this
 * page checks again: the proxy degrades to a shape-only cookie check when the
 * database is unreachable, and a page must never depend on a proxy having run.
 * The check is one cached call, so the duplicate costs nothing.
 */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const target = safeRedirectTarget(typeof next === "string" ? next : undefined);

  if (await getSession()) {
    redirect(target);
  }

  return (
    <>
      <div className="mb-xl text-center">
        <h1 className="font-display text-display-md text-ink">Bille</h1>
        <p className="mt-xxs text-body text-ink-muted-80">
          Invoicing and business management.
        </p>
      </div>

      <Card padding="lg">
        <h2 className="mb-md font-display text-body-strong text-ink">Sign in</h2>
        <LoginForm redirectTo={target} />
      </Card>

      <p className="mt-lg text-center text-caption text-ink-muted-48">
        New here? <TextLink href="/setup">Create your business account</TextLink>.
      </p>

      <p className="mt-xs text-center text-caption text-ink-muted-48">
        Trouble signing in? The account owner can reset your password and sign your
        other devices out.
      </p>
    </>
  );
}
