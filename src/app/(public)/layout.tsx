import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Finvoyce", template: "%s · Finvoyce" },
  // A client-facing document link is never something a search engine should
  // index, and there is no session here for a crawler to accidentally act on.
  robots: { index: false, follow: false },
};

/**
 * The client-facing shell — no session, no global nav, nowhere else to go.
 * Wider than `(auth)`'s 420px lock (`src/app/(auth)/layout.tsx`): an A4
 * document needs room to breathe.
 */
export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas-parchment">
      <main className="flex flex-1 justify-center px-lg py-xxl">
        <div className="w-full max-w-[880px]">{children}</div>
      </main>
    </div>
  );
}
