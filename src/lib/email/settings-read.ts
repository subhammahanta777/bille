import "server-only";

/**
 * A settings-row read with no RBAC gate, for callers that have no request to
 * gate against.
 *
 * `@/lib/settings/queries#getSettings` is the read every page should use — it
 * calls `requireUser()` first. This module exists because `send.ts` also runs
 * from a BullMQ worker process and from the queue's synchronous fallback path,
 * neither of which has a cookie to resolve a session from; `requireUser()`
 * would throw before the settings row is even fetched. Sending mail is a
 * system operation triggered by code that has already been authorised (a
 * Server Action gated on its own permission, or a scheduled job), not a
 * user-facing read, so skipping the gate here does not leak anything a settings
 * page would not already show a signed-in user.
 *
 * `businessId` is required, not resolved from a session, for the same reason:
 * a worker job has no session to resolve it from, and the caller that
 * authorised the send (a Server Action, a queued job payload) already knows
 * which business it is sending for — see the `businessId` field on
 * `SendEmailOptions`.
 */

import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { settings, type Settings } from "@/db/schema";

export async function readSettingsRow(businessId: string): Promise<Settings | null> {
  const [row] = await db.select().from(settings).where(eq(settings.businessId, businessId)).limit(1);
  return row ?? null;
}
