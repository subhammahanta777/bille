import "server-only";

/**
 * Device / session management — §3: "Password management and device/session
 * control should be available to the owner."
 *
 * These are the *authorised* read helpers. `./store.ts` holds the raw queries
 * and will happily return anything; nothing outside this module should call
 * `listActiveSessionRecords` directly, because the guard is the point.
 */

import { getSession } from "./session";
import { requireOwner, requireUser } from "./rbac";
import { listActiveSessionRecords, type ActiveSessionRecord } from "./store";
import { describeUserAgent } from "./user-agent";

export { describeUserAgent };

export interface ActiveSessionView extends ActiveSessionRecord {
  /** True for the session that issued the current request. */
  isCurrent: boolean;
  /** "Chrome on macOS"-style summary derived from the stored user agent. */
  device: string;
}

function decorate(
  records: ActiveSessionRecord[],
  currentSessionId: string | undefined,
): ActiveSessionView[] {
  return records.map((record) => ({
    ...record,
    isCurrent: record.id === currentSessionId,
    device: describeUserAgent(record.userAgent),
  }));
}

/**
 * Every live session across the whole business. Owner-only: this exposes when
 * and from where each team member is working.
 */
export async function listAllActiveSessions(): Promise<ActiveSessionView[]> {
  await requireOwner();
  const context = await getSession();
  return decorate(await listActiveSessionRecords(), context?.session.id);
}

/** The caller's own devices. Available to every signed-in user. */
export async function listMyActiveSessions(): Promise<ActiveSessionView[]> {
  const user = await requireUser();
  const context = await getSession();
  return decorate(await listActiveSessionRecords(user.id), context?.session.id);
}

/**
 * One user's live sessions. The owner may inspect anybody; everyone else may
 * only inspect themselves — enforced here rather than by which link was clicked.
 */
export async function listActiveSessionsForUser(userId: string): Promise<ActiveSessionView[]> {
  const user = await requireUser();
  if (user.id !== userId) await requireOwner();

  const context = await getSession();
  return decorate(await listActiveSessionRecords(userId), context?.session.id);
}
