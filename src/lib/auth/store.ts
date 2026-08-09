/**
 * Every database read and write the auth module performs.
 *
 * Kept free of `next/headers` and `server-only` on purpose: `proxy.ts` runs
 * outside the React request scope and still needs `lookupSessionByToken`, and
 * the CLI verification script needs `authenticate`. The cookie-bound wrappers
 * live in `./session.ts`.
 *
 * Every user query lists its columns explicitly so `hashedPassword` can only
 * leave this file through `findCredentialsByEmail`, which exists for exactly
 * one caller.
 */

import { and, asc, desc, eq, gt, lt, sql } from "drizzle-orm";

import { db, type Database, type Transaction } from "@/db/client";
import { sessions, users } from "@/db/schema";

import { hashSessionToken, looksLikeSessionToken, sessionExpiry } from "./tokens";
import type { AuthContext, AuthSession, AuthUser, SessionOrigin } from "./types";

type Db = Database | Transaction;

const userColumns = {
  id: users.id,
  businessId: users.businessId,
  email: users.email,
  name: users.name,
  role: users.role,
  permissions: users.permissions,
  isActive: users.isActive,
  lastLoginAt: users.lastLoginAt,
} as const;

/* -------------------------------------------------------------------------- */
/* Users                                                                      */
/* -------------------------------------------------------------------------- */

/** Case-insensitive lookup, matching the `lower(email)` unique index. */
export async function findUserByEmail(
  email: string,
  conn: Db = db,
): Promise<AuthUser | undefined> {
  const [row] = await conn
    .select(userColumns)
    .from(users)
    .where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`)
    .limit(1);
  return row;
}

export async function findUserById(id: string, conn: Db = db): Promise<AuthUser | undefined> {
  const [row] = await conn.select(userColumns).from(users).where(eq(users.id, id)).limit(1);
  return row;
}

/**
 * The one query that can see a password hash. Lives here so `credentials.ts`
 * is the only module that ever holds one, and so nothing else has a reason to
 * select the column.
 */
export async function findCredentialsByEmail(
  email: string,
  conn: Db = db,
): Promise<(AuthUser & { hashedPassword: string }) | undefined> {
  const [row] = await conn
    .select({ ...userColumns, hashedPassword: users.hashedPassword })
    .from(users)
    .where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`)
    .limit(1);
  return row;
}

/** Replaces a stored hash (password change, or a bcrypt cost upgrade on login). */
export async function writePasswordHash(
  userId: string,
  hashedPassword: string,
  conn: Db = db,
): Promise<void> {
  await conn
    .update(users)
    .set({ hashedPassword, updatedAt: new Date() })
    .where(eq(users.id, userId));
}

/** Stamps `lastLoginAt`. Separate from authentication so a probe never writes. */
export async function recordLogin(userId: string, conn: Db = db): Promise<void> {
  const now = new Date();
  await conn.update(users).set({ lastLoginAt: now, updatedAt: now }).where(eq(users.id, userId));
}

/* -------------------------------------------------------------------------- */
/* Sessions                                                                   */
/* -------------------------------------------------------------------------- */

/** Inserts the session row for an already-minted token. Returns the row id. */
export async function insertSession(
  userId: string,
  token: string,
  origin: SessionOrigin = {},
  conn: Db = db,
): Promise<AuthSession> {
  const now = new Date();
  const [row] = await conn
    .insert(sessions)
    .values({
      id: hashSessionToken(token),
      userId,
      expiresAt: sessionExpiry(now),
      lastUsedAt: now,
      ipAddress: origin.ipAddress ?? null,
      userAgent: origin.userAgent ?? null,
    })
    .returning();

  if (!row) throw new Error("Failed to create session.");
  return row;
}

/**
 * Resolve a raw cookie token to its session and user in a single round trip.
 *
 * Returns `null` for anything less than a live session belonging to an active
 * user: malformed token, unknown token, expired row, deactivated account. The
 * expiry is filtered in SQL rather than in JS so a clock-skewed app server
 * cannot accidentally accept a dead session.
 */
export async function lookupSessionByToken(
  token: string | undefined | null,
  conn: Db = db,
): Promise<AuthContext | null> {
  if (!looksLikeSessionToken(token)) return null;

  const [row] = await conn
    .select({
      session: {
        id: sessions.id,
        userId: sessions.userId,
        expiresAt: sessions.expiresAt,
        lastUsedAt: sessions.lastUsedAt,
        ipAddress: sessions.ipAddress,
        userAgent: sessions.userAgent,
        createdAt: sessions.createdAt,
      },
      user: userColumns,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, hashSessionToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);

  if (!row || !row.user.isActive) return null;
  return row;
}

/**
 * Slide the session window. Called at most once an hour per session (see
 * `SESSION_TOUCH_INTERVAL_MS`) so ordinary navigation does not write.
 */
export async function touchSession(sessionId: string, conn: Db = db): Promise<void> {
  const now = new Date();
  await conn
    .update(sessions)
    .set({ lastUsedAt: now, expiresAt: sessionExpiry(now) })
    .where(eq(sessions.id, sessionId));
}

export async function deleteSession(sessionId: string, conn: Db = db): Promise<void> {
  await conn.delete(sessions).where(eq(sessions.id, sessionId));
}

export async function deleteSessionByToken(
  token: string | undefined | null,
  conn: Db = db,
): Promise<void> {
  if (!looksLikeSessionToken(token)) return;
  await deleteSession(hashSessionToken(token), conn);
}

export async function deleteSessionsForUser(
  userId: string,
  options: { keepSessionId?: string } = {},
  conn: Db = db,
): Promise<number> {
  const rows = await conn
    .delete(sessions)
    .where(
      options.keepSessionId
        ? and(eq(sessions.userId, userId), sql`${sessions.id} <> ${options.keepSessionId}`)
        : eq(sessions.userId, userId),
    )
    .returning({ id: sessions.id });
  return rows.length;
}

/** Housekeeping: drop rows that are past their expiry. Safe to run on a schedule. */
export async function deleteExpiredSessions(conn: Db = db): Promise<number> {
  const rows = await conn
    .delete(sessions)
    .where(lt(sessions.expiresAt, new Date()))
    .returning({ id: sessions.id });
  return rows.length;
}

/** One row of the owner's device list. */
export interface ActiveSessionRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
}

/**
 * Live sessions for one tenant, newest activity first. `userId` further
 * narrows to one account; omit it for the whole business (the owner's view).
 *
 * `businessId` is required — sessions carry no `business_id` of their own (see
 * the schema note on `businesses`), so it is resolved via the joined `users`
 * row. Without this filter "every session in the business" would mean "every
 * session in the database," across every tenant.
 */
export async function listActiveSessionRecords(
  businessId: string,
  userId?: string,
  conn: Db = db,
): Promise<ActiveSessionRecord[]> {
  const scope = and(
    gt(sessions.expiresAt, new Date()),
    eq(users.businessId, businessId),
    userId ? eq(sessions.userId, userId) : undefined,
  );

  return conn
    .select({
      id: sessions.id,
      userId: sessions.userId,
      userName: users.name,
      userEmail: users.email,
      createdAt: sessions.createdAt,
      lastUsedAt: sessions.lastUsedAt,
      expiresAt: sessions.expiresAt,
      ipAddress: sessions.ipAddress,
      userAgent: sessions.userAgent,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(scope)
    .orderBy(desc(sessions.lastUsedAt), asc(sessions.createdAt));
}

/** The user a session belongs to, for authorising a revoke. */
export async function findSessionOwner(
  sessionId: string,
  conn: Db = db,
): Promise<string | undefined> {
  const [row] = await conn
    .select({ userId: sessions.userId })
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .limit(1);
  return row?.userId;
}
