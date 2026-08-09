import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { env } from "../env";
import * as schema from "./schema";

/**
 * The application's Postgres connection.
 *
 * Both the postgres.js pool and the Drizzle instance are cached on `globalThis`.
 * Next.js dev re-evaluates modules on every hot reload; without this cache each
 * edit would open a fresh pool and the server would run out of connections
 * within a few minutes. In production the module is evaluated once and the
 * cache is a no-op.
 *
 * Import `db` for everything. `pgClient` is the raw postgres.js handle and is
 * only there for the rare case that needs it (LISTEN/NOTIFY, COPY). It is
 * deliberately *not* named `sql`, so it can never be confused with drizzle's
 * `sql` tagged template.
 */

declare global {
  var __billeSql: ReturnType<typeof postgres> | undefined;
  var __billeDb: PostgresJsDatabase<typeof schema> | undefined;
}

function createConnection() {
  return postgres(env.DATABASE_URL, {
    // Small pool: this is one self-hosted app, not a fleet.
    max: env.NODE_ENV === "production" ? 10 : 5,
    idle_timeout: 20,
    max_lifetime: 60 * 30,
    onnotice: env.NODE_ENV === "development" ? undefined : () => {},
  });
}

export const pgClient = globalThis.__billeSql ?? createConnection();

export const db: PostgresJsDatabase<typeof schema> =
  globalThis.__billeDb ?? drizzle(pgClient, { schema, logger: false });

if (env.NODE_ENV !== "production") {
  globalThis.__billeSql = pgClient;
  globalThis.__billeDb = db;
}

export type Database = typeof db;

/**
 * A transaction handle. Write repository helpers against `Database | Transaction`
 * so callers can compose them inside `db.transaction(...)`.
 */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Closes the pool. For CLI scripts only — never call this from a request. */
export async function closeConnection(): Promise<void> {
  await pgClient.end({ timeout: 5 });
  globalThis.__billeSql = undefined;
  globalThis.__billeDb = undefined;
}

export * as schema from "./schema";
