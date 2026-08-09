import "server-only";

/**
 * The two guards every expense query and mutation opens with.
 *
 * Reading is gated on `view_financials` and writing on `manage_expenses`, which
 * is what puts the accountant role (read plus exports, per §3 of the spec) on
 * the right side of the line: they can see the expense ledger and its receipts,
 * and cannot alter it. A team member's `expensesManage` override flips the
 * write side per person without touching the read side.
 *
 * These are wrappers rather than direct `requirePermission` calls at each site
 * so the mapping lives in one place and cannot drift between the list view, the
 * receipt route and the Server Actions.
 */

import { requirePermission, type AuthUser } from "@/lib/auth";

/** May look at expenses and their receipts. */
export function requireExpenseAccess(): Promise<AuthUser> {
  return requirePermission("view_financials");
}

/** May create, edit or delete expenses and their receipts. */
export function requireExpenseManagement(): Promise<AuthUser> {
  return requirePermission("manage_expenses");
}
