/**
 * The unauthenticated shell.
 *
 * Deliberately none of the application chrome from `(app)/layout.tsx` — no
 * global nav, no sub-nav, no footer. A signed-out visitor has nowhere to
 * navigate to, and a nav full of links that all bounce back here would be a
 * lie. Just parchment, centred content, and the wordmark.
 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas-parchment">
      <main className="flex flex-1 items-center justify-center px-lg py-xxl">
        <div className="w-full max-w-[420px]">{children}</div>
      </main>
    </div>
  );
}
