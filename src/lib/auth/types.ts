/**
 * Shared auth types. Pure type declarations only — importing this never pulls a
 * database pool into a client bundle or a test.
 */

import type { UserPermissions, UserRole } from "@/db/schema";

/**
 * The authenticated user as the rest of the application sees them.
 *
 * Note what is *not* here: `hashedPassword`. Every query in `./store.ts`
 * projects columns explicitly so the hash cannot escape the auth module by
 * accident, e.g. by being serialised into an RSC payload.
 */
export interface AuthUser {
  id: string;
  /** The tenant this user belongs to. Every business-data query must scope by it. */
  businessId: string;
  email: string;
  name: string;
  role: UserRole;
  permissions: UserPermissions | null;
  isActive: boolean;
  lastLoginAt: Date | null;
}

/** The session row backing the current request. */
export interface AuthSession {
  /** SHA-256 of the cookie token — safe to render, useless to an attacker. */
  id: string;
  userId: string;
  expiresAt: Date;
  lastUsedAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface AuthContext {
  user: AuthUser;
  session: AuthSession;
}

/** Where a session was created from, recorded for the owner's device list. */
export interface SessionOrigin {
  ipAddress?: string | null;
  userAgent?: string | null;
}
