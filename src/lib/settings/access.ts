import "server-only";

/**
 * The guards every settings mutation opens with (§3, §6).
 *
 * §6 requires access to be "gated by authentication and role-based
 * authorization", and §3 asks specifically that a team member be able to create
 * documents while being unable to "change tax or payment settings". That rule is
 * enforced *here*, in the data layer, not by hiding a button: every Server
 * Action in `./actions.ts` calls one of these before it reads a single form
 * field, so a hand-crafted POST fails exactly as hard as the disabled fieldset
 * implies it should.
 *
 * They are thin wrappers rather than inline `requirePermission` calls so the
 * domain → permission mapping lives in exactly one place (`./permissions.ts`)
 * and cannot drift between the page that renders the form and the action that
 * accepts it.
 */

import { requirePermission, type AuthUser } from "@/lib/auth";

import { SETTINGS_DOMAIN_PERMISSION, type SettingsDomain } from "./permissions";

/** Generic form: require whatever `domain` needs. */
export function requireSettingsDomain(domain: SettingsDomain): Promise<AuthUser> {
  return requirePermission(SETTINGS_DOMAIN_PERMISSION[domain]);
}

/** Business identity, contact details and tax identifiers. */
export function requireBusinessSettingsManagement(): Promise<AuthUser> {
  return requireSettingsDomain("business");
}

/** Bank details, accepted payment methods and payment instructions. */
export function requirePaymentSettingsManagement(): Promise<AuthUser> {
  return requireSettingsDomain("payments");
}

/** Tax rates, the tax note and the fiscal year start. */
export function requireTaxSettingsManagement(): Promise<AuthUser> {
  return requireSettingsDomain("tax");
}

/** Numbering schemes and the next value each sequence will issue. */
export function requireNumberingManagement(): Promise<AuthUser> {
  return requireSettingsDomain("numbering");
}

/** Currency, locale, payment terms and the default notes/footer. */
export function requireDocumentDefaultsManagement(): Promise<AuthUser> {
  return requireSettingsDomain("defaults");
}
