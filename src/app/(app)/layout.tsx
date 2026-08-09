import { redirect } from "next/navigation";

import { AppFooter } from "@/components/shell/app-footer";
import { GlobalNav } from "@/components/shell/global-nav";
import { SubNav } from "@/components/shell/sub-nav";
import { isEmailVerified } from "@/lib/accounts/store";
import { getSession } from "@/lib/auth/session";

/**
 * The authenticated application shell: {component.global-nav} (44px, black) →
 * {component.sub-nav-frosted} (52px, parchment + backdrop blur, sticky) →
 * page content → {component.footer}.
 *
 * `main` supplies the shared content container (1440px lock, {spacing.lg}
 * gutters, {spacing.xl} vertical rhythm). Pages should render straight into it
 * without adding their own outer padding — use PageHeader at the top and the
 * primitives below it.
 *
 * This layout is also where an unconfirmed email address is refused. Every
 * `(app)` route renders through here, so it is the one choke point that covers
 * all of them — signing up used to hand out a session and let the owner
 * straight into the application whether or not the verification link was ever
 * opened (or, when system SMTP was misconfigured, ever sent). The wizard at
 * `/setup` is deliberately outside this group and stays reachable, so a new
 * owner can still finish configuring the business before confirming.
 *
 * A signed-out request never gets this far — `src/proxy.ts` sends it to
 * `/login` first — so the null-session branch here is only a backstop for a
 * deployment that bypasses the proxy, and defers to each page's own
 * `requireUser()` rather than guessing.
 */
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await getSession();
  if (session && !(await isEmailVerified(session.user.id, session.user.email))) {
    redirect("/verify-email");
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-lg focus:top-lg focus:z-50 focus:rounded-sm focus:bg-ink focus:px-md focus:py-xs focus:text-button-utility focus:text-on-dark"
      >
        Skip to content
      </a>

      <GlobalNav />
      <SubNav />

      <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-lg py-xl">
        {children}
      </main>

      <AppFooter />
    </div>
  );
}
