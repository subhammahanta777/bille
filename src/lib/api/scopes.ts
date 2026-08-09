/**
 * The API's scope vocabulary.
 *
 * Deliberately **identical strings** to `PermissionAction` from
 * `src/lib/auth/permissions.ts` — "mapped onto the existing RBAC permissions"
 * means reusing that vocabulary, not inventing a parallel one. Only the actions
 * relevant to clients, products, documents and payments (§5's "API for
 * integration with external systems and online stores") are offered as scopes;
 * settings, branding, team and tax management stay owner-only surfaces that no
 * external system has legitimate reason to touch over this API.
 *
 * A token's scopes are chosen by the owner at creation time (only the owner may
 * create or revoke a token — see `token-store.ts`), so there is no further
 * per-scope role check to run: the owner is the authority that grants them.
 */

import type { PermissionAction } from "@/lib/auth/permissions";

export const API_SCOPES = [
  "view_document",
  "create_document",
  "edit_document",
  "send_document",
  "manage_clients",
  "manage_products",
  "manage_payments",
] as const satisfies readonly PermissionAction[];

export type ApiScope = (typeof API_SCOPES)[number];

export function isApiScope(value: unknown): value is ApiScope {
  return typeof value === "string" && (API_SCOPES as readonly string[]).includes(value);
}

export const API_SCOPE_LABELS: Record<ApiScope, string> = {
  view_document: "Read documents (invoices, estimates, and the rest)",
  create_document: "Create documents",
  edit_document: "Edit draft documents",
  send_document: "Issue / send documents",
  manage_clients: "Read and write the client directory",
  manage_products: "Read and write the product catalogue",
  manage_payments: "Read and record payments",
};
