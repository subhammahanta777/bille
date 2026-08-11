import Link from "next/link";

/**
 * The setup-wizard shell.
 *
 * Wider than `(auth)/layout.tsx`'s 420px column — the wizard's later steps
 * carry real forms, not a single email/password pair — but otherwise the same
 * treatment, since a first-run visitor has exactly as little to navigate to as
 * a signed-out one.
 *
 * The wordmark is that treatment, and it was missing: this comment claimed it
 * while the markup rendered only a bare parchment column, so every wizard step
 * was a dead end with no route back to the landing page. It links to `/` for
 * the same reason the auth shell's does.
 */
export default function SetupLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas-parchment">
      <div className="mx-auto w-full max-w-[640px] px-lg pt-xl text-center">
        <h1 className="font-display text-display-md text-ink">
          <Link
            href="/"
            className="focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-focus"
          >
            finvoyce
          </Link>
        </h1>
      </div>

      <main className="flex flex-1 justify-center px-lg py-xl">
        <div className="w-full max-w-[640px]">{children}</div>
      </main>
    </div>
  );
}
