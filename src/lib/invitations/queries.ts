import "server-only";

/**
 * Reads for team invitations (approved-scope item 2).
 *
 * `listPendingInvitations` is owner-only, matching `@/lib/team/queries.ts`'s
 * `listTeamMembers` — the pending list is exactly as sensitive as the member
 * list it complements. `previewInvitation` is the one deliberately public
 * read in this module: the `/invite/[token]` page has to show *something*
 * before the visitor has any credential, and the token itself is what makes
 * that safe to answer.
 */

import { findActiveAccountToken, listPendingInvitationTokens } from "@/lib/accounts/store";
import { ROLE_LABELS, requirePermission } from "@/lib/auth";

import { USER_ROLES, type InvitableRole } from "./schema";

function isInvitableRole(value: unknown): value is InvitableRole {
  return typeof value === "string" && (USER_ROLES as readonly string[]).includes(value);
}

export interface PendingInvitationView {
  id: string;
  email: string;
  roleLabel: string;
  name: string | null;
  createdAt: Date;
  expiresAt: Date;
}

/**
 * Owner-only. Every invitation still open (not accepted, revoked or expired)
 * for the caller's own business — an owner never sees another business's
 * pending invitations.
 */
export async function listPendingInvitations(): Promise<PendingInvitationView[]> {
  const actor = await requirePermission("manage_team");

  const rows = await listPendingInvitationTokens(actor.businessId);
  return rows
    .filter((row) => isInvitableRole(row.role))
    .map((row) => ({
      id: row.id,
      email: row.email,
      roleLabel: ROLE_LABELS[row.role as InvitableRole],
      name: row.name,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
    }));
}

/** For the `/invite/[token]` page. Read-only — never consumes the token. */
export async function previewInvitation(
  token: string,
): Promise<{ email: string; roleLabel: string; name: string | null } | null> {
  const invite = await findActiveAccountToken(token, "invite");
  if (!invite || !isInvitableRole(invite.role)) return null;
  return { email: invite.email, roleLabel: ROLE_LABELS[invite.role], name: invite.name };
}
