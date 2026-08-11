/**
 * Runs once, in vitest's main process, before any spec file loads.
 *
 * Provisions a disposable database — drop it if a previous crashed run left
 * one behind, create it fresh, run the real Drizzle migrations against it —
 * Everything is torn down in the returned teardown function, which vitest
 * calls after the whole run finishes.
 *
 * Redis used to be provisioned and PINGed here too. Nothing in the
 * application connects to Redis any more — background work moved to
 * `/api/cron` plus Postgres — so requiring a live Redis to run the suite
 * would only be a barrier to entry that proves nothing.
 *
 * This file (and only this file) is allowed to touch `maintenanceDatabaseUrl`
 * — the developer's own database — and only ever to run `CREATE DATABASE` /
 * `DROP DATABASE` naming the *integration* database. It never reads or writes
 * a row of `app_dev`.
 */

// Must be the first import — see the comment at the top of ./env.ts.
import {
  integrationDatabaseName,
  integrationDatabaseUrl,
  maintenanceDatabaseUrl,
} from "./env";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const SAFE_IDENTIFIER = /^[a-z][a-z0-9_]{0,48}$/;

/**
 * Kills anything still connected and drops the database, if it exists. Safe
 * to call whether or not a previous run left one behind — that is the whole
 * reason it goes through `pg_terminate_backend` first rather than assuming a
 * clean slate. Runs against the server, not any particular client process, so
 * it does not matter that the connections it is killing were opened by a
 * *different* OS process (a vitest fork running the actual tests).
 */
async function terminateAndDrop(): Promise<void> {
  const admin = postgres(maintenanceDatabaseUrl, { max: 1, onnotice: () => {} });
  try {
    await admin`
      select pg_terminate_backend(pid)
      from pg_stat_activity
      where datname = ${integrationDatabaseName} and pid <> pg_backend_pid()
    `;
    await admin.unsafe(`drop database if exists "${integrationDatabaseName}"`);
  } finally {
    await admin.end({ timeout: 5 });
  }
}

async function dropAndCreateDatabase(): Promise<void> {
  if (!SAFE_IDENTIFIER.test(integrationDatabaseName)) {
    // env.ts already checks this; re-checked here because this is the
    // function that actually interpolates the name into DDL.
    throw new Error(`Refusing to touch database named "${integrationDatabaseName}".`);
  }

  await terminateAndDrop();

  const admin = postgres(maintenanceDatabaseUrl, { max: 1, onnotice: () => {} });
  try {
    await admin.unsafe(`create database "${integrationDatabaseName}"`);
  } finally {
    await admin.end({ timeout: 5 });
  }
}

async function runMigrations(): Promise<void> {
  const migrationClient = postgres(integrationDatabaseUrl, { max: 1, onnotice: () => {} });
  try {
    const migrationDb = drizzle(migrationClient);
    await migrate(migrationDb, { migrationsFolder: "./src/db/migrations" });
  } finally {
    await migrationClient.end({ timeout: 5 });
  }
}

export default async function setup(): Promise<() => Promise<void>> {
  await dropAndCreateDatabase();
  await runMigrations();

  return terminateAndDrop;
}
