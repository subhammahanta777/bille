/**
 * The permission matrix.
 *
 * This module is deliberately **pure**: no database, no `next/headers`, no
 * `server-only`. `can()` has to be callable from a Server Component, a Server
 * Action, a BullMQ worker and a unit test without dragging a Postgres pool into
 * any of them. Everything that needs I/O lives in `./rbac.ts`.
 *
 * Roles come from `docs/requirements.md` §3:
 *
 *   owner        full access to all documents, settings and financial data,
 *                plus team management and device/session control.
 *   team_member  "configurable permissions (for example, the ability to create
 *                documents but not change tax or payment settings)".
 *   accountant   "read access to financial documents and exports".
 */

import type { UserPermissions, UserRole } from "@/db/schema";

export type { UserRole, UserPermissions };

/** Every distinct thing the application asks permission for. */
export const PERMISSION_ACTIONS = [
  // Documents (invoices, estimates, pro formas, POs, delivery + credit notes).
  "view_document",
  "create_document",
  "edit_document",
  "delete_document",
  "send_document",
  // Records.
  "manage_clients",
  "manage_products",
  "manage_expenses",
  "manage_payments",
  // Money-out surfaces.
  "view_financials",
  "export_data",
  // Configuration.
  "manage_settings",
  "manage_tax_settings",
  "manage_payment_settings",
  "manage_branding",
  "manage_team",
] as const;

export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

/** The minimum shape `can()` needs. Any row from `users` satisfies it. */
export interface PermissionSubject {
  role: UserRole;
  permissions?: UserPermissions | null;
  isActive?: boolean;
}

type Matrix = Record<UserRole, Readonly<Record<PermissionAction, boolean>>>;

const ALL_TRUE = Object.fromEntries(
  PERMISSION_ACTIONS.map((action) => [action, true]),
) as Record<PermissionAction, boolean>;

/**
 * Base grants per role, before any per-user override.
 *
 * `team_member` gets the document workflow and the records that feed it, but
 * not deletion (an issued invoice is a legal record), not payments, and no
 * configuration at all. `accountant` is strictly read-plus-export.
 */
export const ROLE_MATRIX: Matrix = {
  owner: ALL_TRUE,

  team_member: {
    view_document: true,
    create_document: true,
    edit_document: true,
    delete_document: false,
    send_document: true,
    manage_clients: true,
    manage_products: true,
    manage_expenses: true,
    manage_payments: false,
    view_financials: true,
    export_data: false,
    manage_settings: false,
    manage_tax_settings: false,
    manage_payment_settings: false,
    manage_branding: false,
    manage_team: false,
  },

  accountant: {
    view_document: true,
    create_document: false,
    edit_document: false,
    delete_document: false,
    send_document: false,
    manage_clients: false,
    manage_products: false,
    manage_expenses: false,
    manage_payments: false,
    view_financials: true,
    export_data: true,
    manage_settings: false,
    manage_tax_settings: false,
    manage_payment_settings: false,
    manage_branding: false,
    manage_team: false,
  },
};

/**
 * Actions a `team_member`'s `users.permissions` JSON may flip, and the key that
 * flips them. The spec calls team-member permissions "configurable", so an
 * owner can both widen and narrow this role per person.
 *
 * Three actions are deliberately absent and therefore *never* grantable:
 * `manage_team`, `manage_payment_settings` and `manage_tax_settings`. Team
 * management is the owner's by definition (§3), and payment/tax configuration
 * is the example the spec itself gives of what a team member must not touch.
 * `UserPermissions.taxSettingsManage` exists in the schema and is intentionally
 * not honoured as a *grant* here — see `applyOverride`, which still lets it
 * (redundantly) deny.
 */
const OVERRIDE_KEYS: Partial<Record<PermissionAction, keyof UserPermissions>> = {
  create_document: "documentsCreate",
  edit_document: "documentsEdit",
  delete_document: "documentsDelete",
  send_document: "documentsSend",
  manage_clients: "clientsManage",
  manage_products: "productsManage",
  manage_expenses: "expensesManage",
  manage_payments: "paymentsManage",
  view_financials: "reportsView",
  export_data: "exportsRun",
  manage_settings: "settingsManage",
  manage_branding: "themesManage",
};

/** Overrides that may only ever tighten, never loosen. */
const DENY_ONLY_KEYS: Partial<Record<PermissionAction, keyof UserPermissions>> = {
  manage_tax_settings: "taxSettingsManage",
};

/**
 * Does `subject` have permission to perform `action`?
 *
 * Deactivated users are denied everything — deactivating a team member must not
 * require also revoking every grant one by one.
 */
export function can(
  subject: PermissionSubject | null | undefined,
  action: PermissionAction,
): boolean {
  if (!subject) return false;
  if (subject.isActive === false) return false;

  const base = ROLE_MATRIX[subject.role];
  if (!base) return false;

  const granted = base[action] ?? false;

  // Only `team_member` carries per-user overrides. The owner has everything and
  // the accountant's read-only contract is the point of the role.
  if (subject.role !== "team_member") return granted;

  const denyKey = DENY_ONLY_KEYS[action];
  if (denyKey && subject.permissions?.[denyKey] === false) return false;

  const key = OVERRIDE_KEYS[action];
  if (!key) return granted;

  const override = subject.permissions?.[key];
  return typeof override === "boolean" ? override : granted;
}

/** `can()` for a whole list — true only when every action is permitted. */
export function canAll(
  subject: PermissionSubject | null | undefined,
  actions: readonly PermissionAction[],
): boolean {
  return actions.every((action) => can(subject, action));
}

/** The full resolved grant set, handy for shipping to a client component. */
export function permissionSet(
  subject: PermissionSubject | null | undefined,
): Record<PermissionAction, boolean> {
  return Object.fromEntries(
    PERMISSION_ACTIONS.map((action) => [action, can(subject, action)]),
  ) as Record<PermissionAction, boolean>;
}

/** Human-readable role name for the UI. */
export const ROLE_LABELS: Record<UserRole, string> = {
  owner: "Owner",
  team_member: "Team member",
  accountant: "Accountant",
};

export function hasRole(
  subject: PermissionSubject | null | undefined,
  roles: readonly UserRole[],
): boolean {
  if (!subject) return false;
  if (subject.isActive === false) return false;
  return roles.includes(subject.role);
}
