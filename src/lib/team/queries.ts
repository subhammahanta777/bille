import "server-only";

/**
 * Reads for team management (§3).
 *
 * Owner-only, without exception: the member list exposes who has access, what
 * they can do and when they last signed in, which is precisely the information
 * an attacker with a team member's session would want. `requireOwner()` is the
 * first line of every export.
 */

import { and, asc, count, eq, gt, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { sessions, users, type UserPermissions, type UserRole } from "@/db/schema";
import { requireOwner } from "@/lib/auth/rbac";

/*
 * Live sessions per user, as a correlated subquery.
 *
 * Written as raw, aliased SQL rather than with `${sessions.userId}` because
 * drizzle renders a column inside a `sql` template *unqualified*: the
 * interpolated form compiles to `where "user_id" = "id"`, which resolves both
 * names against `sessions` and compares a session's user id to its own id — so
 * every count comes back 0. The alias plus the fully-named outer table is what
 * keeps the correlation real.
 */
const liveSessionCount = sql<number>`(
  select count(*)::int
  from sessions sess
  where sess.user_id = users.id and sess.expires_at > now()
)`;

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  permissions: UserPermissions | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  /** Live sessions, so "sign this person out everywhere" has something to act on. */
  activeSessions: number;
}

/** Everyone with an account, owners first, then alphabetically. */
export async function listTeamMembers(): Promise<TeamMember[]> {
  const owner = await requireOwner();

  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      permissions: users.permissions,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
      activeSessions: liveSessionCount,
    })
    .from(users)
    .where(eq(users.businessId, owner.businessId))
    .orderBy(sql`case when ${users.role} = 'owner' then 0 else 1 end`, asc(users.name));

  return rows;
}

/** One member, for the edit form. */
export async function getTeamMember(userId: string): Promise<TeamMember | null> {
  const owner = await requireOwner();

  const [row] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      permissions: users.permissions,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
      activeSessions: liveSessionCount,
    })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.businessId, owner.businessId)))
    .limit(1);

  return row ?? null;
}

/**
 * How many *active* owners there are.
 *
 * The guard behind "you cannot remove the last owner": demoting or deactivating
 * the only owner would leave an installation whose team, tax and payment
 * settings nobody can ever change again, recoverable only with `psql`.
 */
export async function countActiveOwners(): Promise<number> {
  const owner = await requireOwner();

  const [row] = await db
    .select({ value: count() })
    .from(users)
    .where(
      and(
        eq(users.businessId, owner.businessId),
        eq(users.role, "owner"),
        eq(users.isActive, true),
      ),
    );

  return row?.value ?? 0;
}

/** Live sessions across the business, for the device list. */
export async function countLiveSessions(): Promise<number> {
  const owner = await requireOwner();

  const [row] = await db
    .select({ value: count() })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(eq(users.businessId, owner.businessId), gt(sessions.expiresAt, new Date())),
    );

  return row?.value ?? 0;
}
