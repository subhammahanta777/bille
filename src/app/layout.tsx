import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

import { env } from "@/env";

/*
 * SF Pro is proprietary and only resolves on Apple platforms. Inter is the
 * substitute named in DESIGN-apple.md; loading it here means a PDF rendered by
 * headless Chromium looks the same as the on-screen preview on any host.
 */
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

/*
 * The whole growth loop is people pasting the URL into Slack, DMs and tweets,
 * so the link has to arrive as a card, not a bare blue string. `metadataBase`
 * turns the file-convention `opengraph-image` into an absolute URL (it defaults
 * to `APP_URL`, so this is inert-safe locally and correct once APP_URL is the
 * real domain in prod), and the `openGraph`/`twitter` blocks give the card its
 * title, description and large image. The default description doubles as the
 * one-line pitch a search result shows.
 */
export const metadata: Metadata = {
  metadataBase: new URL(env.APP_URL),
  title: {
    default: "Finvoyce — Make an invoice, free",
    template: "%s — Finvoyce",
  },
  description:
    "Build a professional invoice in your browser, free — no account needed to start. Pick a look, download the PDF, keep it in a free account when you are ready.",
  openGraph: {
    type: "website",
    siteName: "Finvoyce",
    title: "Make an invoice, free",
    description:
      "Build a professional invoice in your browser and download the PDF — no account needed to start.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Make an invoice, free",
    description:
      "Build a professional invoice in your browser and download the PDF — no account needed to start.",
  },
};

/*
 * The design system is light-dominant by definition — DESIGN-apple.md documents
 * the daytime variant only and lists dark-mode counterparts as a known gap — so
 * the shell declares `light` rather than inheriting the OS preference and
 * half-rendering a scheme that has no tokens.
 *
 * `themeColor` must be a literal: it is consumed by the browser's own chrome
 * (the Android address bar, the iOS status bar), which parses this metadata
 * before any stylesheet loads and cannot resolve `var(--color-surface-black)`.
 *
 * The literal below is *exactly* the value of `--color-surface-black` in
 * globals.css. It is deliberately that token and not {colors.ink} (#1d1d1f):
 * browser chrome sits directly above {component.global-nav}, which is
 * `bg-surface-black`, and the two must match or the strip appears to float on a
 * lighter band. Pure black is a real palette entry used for that one surface —
 * see the token block in globals.css — and this is the only hex in src/app or
 * src/components outside that file. If the token ever changes, change it here
 * too; there is no way to derive one from the other.
 */
export const viewport: Viewport = {
  colorScheme: "light",
  // Keep in step with `--color-surface-black` in src/app/globals.css.
  themeColor: "#000000",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
