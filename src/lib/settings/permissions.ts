/**
 * Which permission governs which settings domain (§3, §5).
 *
 * Deliberately **pure** — no database, no `server-only` — so a client component
 * deciding whether to render a save button, a Server Action deciding whether to
 * touch the row, and a unit test asserting the rule can all agree without
 * anyone importing a Postgres pool.
 *
 * §3 gives one worked example of the team-member role: "the ability to create
 * documents but not change tax or payment settings". That sentence is the whole
 * reason `manage_tax_settings` and `manage_payment_settings` are separate
 * actions from `manage_settings` in the matrix, and this map is where the
 * separation is spelled out for the settings surfaces.
 */

import { can, type PermissionAction, type PermissionSubject } from "@/lib/auth/permissions";

export type { PermissionAction, PermissionSubject };

/** The configuration areas §5 asks for, one per screen. */
export const SETTINGS_DOMAINS = [
  "business",
  "payments",
  "tax",
  "numbering",
  "defaults",
  "branding",
] as const;

export type SettingsDomain = (typeof SETTINGS_DOMAINS)[number];

/**
 * Domain → the capability required to *change* it.
 *
 * Reading is not in this map on purpose: every signed-in user may read the
 * settings row, because the document editor needs the currency, the payment
 * terms and the tax rate to draw a new invoice at all. Only writes are gated.
 */
export const SETTINGS_DOMAIN_PERMISSION: Record<SettingsDomain, PermissionAction> = {
  business: "manage_settings",
  payments: "manage_payment_settings",
  tax: "manage_tax_settings",
  numbering: "manage_settings",
  defaults: "manage_settings",
  branding: "manage_branding",
};

export const SETTINGS_DOMAIN_LABELS: Record<SettingsDomain, string> = {
  business: "Business details",
  payments: "Payment options",
  tax: "Tax",
  numbering: "Numbering",
  defaults: "Document defaults",
  branding: "Branding and themes",
};

/** The route each domain is edited on, for the settings index. */
export const SETTINGS_DOMAIN_HREF: Record<SettingsDomain, string> = {
  business: "/settings/business",
  payments: "/settings/payments",
  tax: "/settings/tax",
  numbering: "/settings/numbering",
  defaults: "/settings",
  branding: "/settings/branding",
};

/** May `subject` change this settings domain? Non-throwing. */
export function canManageSettingsDomain(
  subject: PermissionSubject | null | undefined,
  domain: SettingsDomain,
): boolean {
  return can(subject, SETTINGS_DOMAIN_PERMISSION[domain]);
}

/**
 * The domains a team member can never be granted, whatever their per-user
 * overrides say. Exported so the team editor can label them honestly rather
 * than offering a switch that the matrix will ignore.
 */
export const OWNER_ONLY_SETTINGS_DOMAINS: readonly SettingsDomain[] = ["payments", "tax"];
