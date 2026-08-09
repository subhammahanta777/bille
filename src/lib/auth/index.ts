/**
 * Server-side auth surface.
 *
 * `import { requireUser, requirePermission, can } from "@/lib/auth"` is the
 * intended entry point for every feature module. Two things are deliberately
 * *not* re-exported here:
 *
 *  - `./actions` — a `"use server"` module; import it directly so the action
 *    references stay traceable.
 *  - `./login-schema` — needs to be importable from a client component, and
 *    this barrel reaches `server-only` code.
 */

export {
  AuthorizationError,
  LOGIN_PATH,
  PERMISSION_ACTIONS,
  ROLE_LABELS,
  ROLE_MATRIX,
  authorize,
  can,
  canAll,
  currentUserCan,
  hasRole,
  isAuthorizationError,
  permissionSet,
  requireAuth,
  requireOwner,
  requirePermission,
  requirePermissions,
  requireRole,
  requireUser,
  type AuthContext,
  type AuthSession,
  type AuthUser,
  type PermissionAction,
  type PermissionSubject,
  type UserRole,
} from "./rbac";

export {
  SESSION_COOKIE_NAME,
  createSession,
  destroySession,
  destroySessionById,
  getCurrentUser,
  getSession,
  getSessionToken,
} from "./session";

export {
  describeUserAgent,
  listActiveSessionsForUser,
  listAllActiveSessions,
  listMyActiveSessions,
  type ActiveSessionView,
} from "./devices";

export { authenticate, changePassword, type AuthenticateResult } from "./credentials";

export { deleteExpiredSessions, deleteSessionsForUser, findUserById } from "./store";
