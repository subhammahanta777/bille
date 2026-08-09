import { AppFooter } from "@/components/shell/app-footer";
import { GlobalNav } from "@/components/shell/global-nav";
import { SubNav } from "@/components/shell/sub-nav";

/**
 * The authenticated application shell: {component.global-nav} (44px, black) →
 * {component.sub-nav-frosted} (52px, parchment + backdrop blur, sticky) →
 * page content → {component.footer}.
 *
 * `main` supplies the shared content container (1440px lock, {spacing.lg}
 * gutters, {spacing.xl} vertical rhythm). Pages should render straight into it
 * without adding their own outer padding — use PageHeader at the top and the
 * primitives below it.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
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
