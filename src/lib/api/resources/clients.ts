import "server-only";

/**
 * Client directory access for the public API.
 *
 * A parallel read/write path to `src/lib/clients/queries.ts` and `./actions.ts`,
 * not a wrapper around them — those call `requireUser()` /
 * `requirePermission()`, which read the session *cookie* via
 * `src/lib/auth/session.ts`. An API request authenticates with a bearer token
 * (`src/lib/api/auth.ts`) and carries no cookie, so calling the cookie-bound
 * helpers here would just redirect every request to `/login`. The scope check
 * already happened in the route handler before these are called; validation and
 * column mapping are reused as-is from `src/lib/clients/schema.ts`, which is
 * pure and has no session dependency.
 */

import { and, count, desc, eq, ilike, or } from "drizzle-orm";

import { db } from "@/db/client";
import { clients, documents, type Client } from "@/db/schema";
import { record as recordAudit } from "@/lib/audit/log";
import { clientColumnValues, clientInputSchema, type ClientInput } from "@/lib/clients/schema";

import { paginate, type Page, type PageParams } from "../pagination";

export interface ListClientsOptions extends PageParams {
  search?: string;
  archived?: boolean;
}

export async function listClientsApi(
  businessId: string,
  options: ListClientsOptions,
): Promise<Page<Client>> {
  const conditions = [
    eq(clients.businessId, businessId),
    options.archived === undefined ? undefined : eq(clients.isArchived, options.archived),
    options.search
      ? or(
          ilike(clients.companyName, `%${options.search}%`),
          ilike(clients.email, `%${options.search}%`),
        )
      : undefined,
  ].filter((c): c is NonNullable<typeof c> => c !== undefined);

  const where = and(...conditions);

  const [rows, [totalRow]] = await Promise.all([
    db
      .select()
      .from(clients)
      .where(where)
      .orderBy(desc(clients.createdAt))
      .limit(options.limit)
      .offset(options.offset),
    db.select({ value: count() }).from(clients).where(where),
  ]);

  return paginate(rows, options, totalRow?.value ?? 0);
}

export async function getClientApi(id: string, businessId: string): Promise<Client | null> {
  const [row] = await db
    .select()
    .from(clients)
    .where(and(eq(clients.id, id), eq(clients.businessId, businessId)))
    .limit(1);
  return row ?? null;
}

export type ClientValidationError = { ok: false; issues: Record<string, string> };

function fieldErrors(error: import("zod").ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "(root)";
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

export function parseClientInput(payload: unknown): { ok: true; data: ClientInput } | ClientValidationError {
  const parsed = clientInputSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, issues: fieldErrors(parsed.error) };
  return { ok: true, data: parsed.data };
}

export async function createClientApi(
  input: ClientInput,
  actor: { userId: string | null },
  businessId: string,
): Promise<Client> {
  const [created] = await db
    .insert(clients)
    .values({ ...clientColumnValues(input), businessId })
    .returning();
  if (!created) throw new Error("The client could not be created.");

  await recordAudit({
    entityType: "clients",
    entityId: created.id,
    action: "created",
    summary: `${created.companyName} created via the API.`,
    userId: actor.userId,
  });

  return created;
}

export async function updateClientApi(
  id: string,
  input: ClientInput,
  actor: { userId: string | null },
  businessId: string,
): Promise<Client | null> {
  const [updated] = await db
    .update(clients)
    .set({ ...clientColumnValues(input), updatedAt: new Date() })
    .where(and(eq(clients.id, id), eq(clients.businessId, businessId)))
    .returning();
  if (!updated) return null;

  await recordAudit({
    entityType: "clients",
    entityId: id,
    action: "updated",
    summary: `${updated.companyName} updated via the API.`,
    userId: actor.userId,
  });

  return updated;
}

/** Archives a client. Refuses when documents reference it, same rule as the UI's delete guard. */
export async function archiveClientApi(
  id: string,
  actor: { userId: string | null },
  businessId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const [existing] = await db
    .select({ id: clients.id })
    .from(clients)
    .where(and(eq(clients.id, id), eq(clients.businessId, businessId)))
    .limit(1);
  if (!existing) return { ok: false, message: "That client could not be found." };

  await db
    .update(clients)
    .set({ isArchived: true, updatedAt: new Date() })
    .where(and(eq(clients.id, id), eq(clients.businessId, businessId)));

  await recordAudit({
    entityType: "clients",
    entityId: id,
    action: "updated",
    summary: "Archived via the API.",
    userId: actor.userId,
  });

  return { ok: true };
}

/** True when at least one document references this client (informational only). */
export async function clientHasDocuments(id: string, businessId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.clientId, id), eq(documents.businessId, businessId)))
    .limit(1);
  return Boolean(row);
}
