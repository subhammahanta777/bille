import "server-only";

/**
 * A short, greppable id tying a message the user can read to the stack trace
 * only the server can see.
 *
 * This exists because of a real production incident. Every document save was
 * failing with "That could not be saved. Nothing was changed — try again." —
 * true, safe, and completely undiagnosable. The underlying error was already
 * being logged, but nothing connected the user's report to the log line, so
 * the only way to investigate was to reproduce the failure, and the failure did
 * not reproduce outside production.
 *
 * The rule this encodes: a failure message that a user might report to us must
 * carry something we can search the logs for. Not the error itself — a caller
 * must never learn whether a constraint name, a column or a foreign key was
 * involved — just the join key.
 *
 * Eight hex characters. Long enough that two failures in the same log window
 * will not collide, short enough that somebody can read it off a screenshot or
 * type it into a chat message without a mistake.
 */

import { randomBytes } from "node:crypto";

/**
 * Logs `error` under a fresh reference and returns that reference.
 *
 * `context` should say what was being attempted, not what went wrong — the
 * error carries the latter. It is the string you will grep for when a user
 * quotes a reference back at you, so keep it stable.
 *
 * Deliberately returns a plain string rather than throwing or formatting a
 * message: the caller owns the wording the user sees, and different surfaces
 * (a form's error state, a route's JSON body) need different shapes.
 */
export function logWithReference(context: string, error: unknown): string {
  const reference = randomBytes(4).toString("hex");
  console.error(`[ref:${reference}] ${context}`, error);
  return reference;
}

/**
 * Appends a reference to a user-facing message.
 *
 * Kept separate from {@link logWithReference} so a caller can log once and
 * render the reference into several places (a message and a "copy diagnostics"
 * control, say) without logging twice and getting two different references.
 */
export function withReference(message: string, reference: string): string {
  return `${message} (reference ${reference})`;
}
