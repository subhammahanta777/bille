import Link from "next/link";

/**
 * The unauthenticated shell.
 *
 * Deliberately none of the application chrome from `(app)/layout.tsx` — no
 * global nav, no sub-nav, no footer. Just parchment, centred content, and the
 * wordmark. The wordmark is the layout's own `h1` and links to `/`: it is the
 * only way out of these pages, and every route in the group used to render its
 * own copy of this exact block.
 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas-parchment">
      <div className="mx-auto w-full max-w-[420px] px-lg pt-xl text-center">
        <h1 className="font-display text-display-md text-ink">
          <Link
            href="/"
            className="focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-focus"
          >
            finvoyce
          </Link>
        </h1>
        <p className="mt-xxs text-body text-ink-muted-80">Invoicing and business management.</p>
      </div>

      <main className="flex flex-1 items-center justify-center px-lg py-xl">
        <div className="w-full max-w-[420px]">{children}</div>
      </main>
    </div>
  );
}
