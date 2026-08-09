/**
 * The setup-wizard shell.
 *
 * Wider than `(auth)/layout.tsx`'s 420px column — the wizard's later steps
 * (tax rates, numbering) carry real forms, not a single email/password pair —
 * but the same parchment-and-wordmark treatment, since a first-run visitor has
 * exactly as little to navigate to as a signed-out one.
 */
export default function SetupLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas-parchment">
      <main className="flex flex-1 justify-center px-lg py-xxl">
        <div className="w-full max-w-[640px]">{children}</div>
      </main>
    </div>
  );
}
