/**
 * Single source of truth for the public compliance pages Stripe requires
 * (support, terms, privacy, cancellation & refund). Edit these four values —
 * every legal page reads from here.
 *
 * Stripe requires a registered company address and a domestic (India) phone
 * number to appear on the support/contact page, so the two placeholders below
 * MUST be filled with real details before you submit the URLs.
 */
export const LEGAL = {
  /** Legal business name as registered (Stripe: "Legal business name"). */
  businessName: "ProdX Consulting",
  /** Product/brand name shown in copy. */
  productName: "Finvoyce",
  /** Public support inbox. */
  supportEmail: "info@finvoyce.com",
  /** Registered company address — required by Stripe on the support page. */
  address: "Millenium Orchid, Sector 12, Kharghar, Navi Mumbai, 410210",
  /** Domestic (India) phone — required by Stripe on the support page. */
  phone: "+91 9787082753",
  /** Shown as "last updated" on every page. Bump when you edit the copy. */
  lastUpdated: "August 11, 2026",
} as const;
