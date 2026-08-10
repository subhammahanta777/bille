/**
 * The complete route map of the application.
 *
 * This file is the single source of truth for navigation. It intentionally
 * lists every planned route up front — including ones whose pages have not been
 * built yet — because the shell is owned by one agent and feature agents must
 * not edit the nav. Adding a page therefore never requires touching this file.
 */
export interface NavRoute {
  href: string;
  label: string;
  /** Longer label used in the mobile tray and the footer where space allows. */
  description?: string;
}

/** Primary navigation, rendered in {component.sub-nav-frosted}, in this order. */
export const PRIMARY_NAV: readonly NavRoute[] = [
  { href: "/dashboard", label: "Dashboard", description: "Financial overview" },
  { href: "/invoices", label: "Invoices", description: "Issue and track invoices" },
  { href: "/estimates", label: "Estimates", description: "Quotes and proposals" },
  { href: "/documents", label: "Documents", description: "Every document type" },
  { href: "/recurring", label: "Recurring", description: "Scheduled billing" },
  { href: "/clients", label: "Clients", description: "Client directory" },
  { href: "/products", label: "Products", description: "Products and services" },
  { href: "/expenses", label: "Expenses", description: "Recorded costs" },
  { href: "/reports", label: "Reports", description: "Revenue and tax reporting" },
  { href: "/settings", label: "Settings", description: "Account, branding, team" },
];

/** Account-level chrome in the slim {component.global-nav}. */
export const GLOBAL_NAV: readonly NavRoute[] = [
  { href: "/documents", label: "All documents" },
  { href: "/reports", label: "Reports" },
  { href: "/settings", label: "Settings" },
];

/** The persistent primary call to action pinned to the right of the sub-nav. */
export const PRIMARY_CTA: NavRoute = { href: "/invoices/new", label: "New invoice" };

export interface FooterColumn {
  heading: string;
  links: readonly NavRoute[];
}

/** {component.footer} — dense link columns covering the whole IA. */
export const FOOTER_COLUMNS: readonly FooterColumn[] = [
  {
    heading: "Documents",
    links: [
      { href: "/invoices", label: "Invoices" },
      { href: "/estimates", label: "Estimates" },
      { href: "/documents", label: "All documents" },
      { href: "/recurring", label: "Recurring invoices" },
    ],
  },
  {
    heading: "Records",
    links: [
      { href: "/clients", label: "Clients" },
      { href: "/products", label: "Products and services" },
      { href: "/expenses", label: "Expenses" },
    ],
  },
  {
    heading: "Insight",
    links: [
      { href: "/dashboard", label: "Dashboard" },
      { href: "/reports", label: "Reports" },
    ],
  },
  {
    heading: "Account",
    links: [
      { href: "/settings", label: "Settings" },
      { href: "/settings/branding", label: "Branding and themes" },
      { href: "/settings/team", label: "Team" },
      { href: "/exports", label: "Exports and backups" },
    ],
  },
];

/**
 * Whether a nav item should render as the current section.
 * `/invoices` stays current on `/invoices/123`, but `/` never matches everything.
 */
export function isRouteActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
