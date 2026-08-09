/**
 * The first module the integration harness loads, in the vitest main process
 * and again in every worker.
 *
 * It has one job and one side effect: work out where the disposable
 * integration database lives, and point `process.env.DATABASE_URL` at it
 * **before** anything can reach `src/env.ts`. `src/db/client.ts` reads the URL
 * at module evaluation and caches the pool on `globalThis`, so there is exactly
 * one moment to get this right and it is here.
 *
 * Import order therefore matters: `./env` must be the first import of
 * `src/test/support/setup.ts` (the vitest `setupFiles` entry) and of
 * `src/test/support/global-setup.ts`. Nothing else in `src/test` may import
 * `@/db/client` above a `./env` import.
 *
 * **This module runs more than once per test run, in more than one OS
 * process, and that is exactly what breaks the naive version of it.**
 * `globalSetup` (a separate process from every test file — vitest's
 * `pool: "forks"` runs each test file, or batch of files, in its own forked
 * child) imports this first and mutates `process.env.DATABASE_URL` to point at
 * the integration database. `child_process.fork` inherits the parent's
 * `process.env` by default, so by the time a worker fork imports this same
 * module, `process.env.DATABASE_URL` *already* holds the integration URL —
 * not the developer's. Reading `DATABASE_URL` a second time to find "the
 * developer's own database" would find the integration database instead, and
 * the safety check below (integration name === development name) would trip
 * on every single worker. The fix is to snapshot the original value once,
 * under a name this module never overwrites, and have every later import — in
 * whichever process — prefer that snapshot over `DATABASE_URL` itself.
 */

import { config } from "dotenv";

// Next.js loads these itself; a plain vitest worker does not.
config({ path: [".env.local", ".env"], quiet: true });

/**
 * Postgres identifiers are interpolated into `CREATE DATABASE` / `DROP
 * DATABASE`, which cannot be parameterised. Anything but a plain lowercase
 * identifier is refused rather than quoted-and-hoped.
 */
const SAFE_IDENTIFIER = /^[a-z][a-z0-9_]{0,48}$/;

function requireEnv(name: string, hint: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. ${hint}`);
  return value;
}

const SERVICES_HINT =
  "The integration suite talks to the real services — start them with " +
  "`docker compose up -d` and copy .env.example to .env.local.";

function requireUrl(name: "DATABASE_URL" | "REDIS_URL"): string {
  return requireEnv(name, SERVICES_HINT);
}

/**
 * Preserved across the fork boundary on purpose — see the module comment.
 * Set once, by whichever process (main or worker) imports this module first;
 * every later import in any process of this same `vitest` invocation finds it
 * already set and leaves it alone, so it always names the developer's real
 * database even after `DATABASE_URL` itself has been overwritten below.
 */
const PRESERVED_DEVELOPMENT_URL_KEY = "BILLE_DEVELOPMENT_DATABASE_URL";

process.env[PRESERVED_DEVELOPMENT_URL_KEY] ??= requireUrl("DATABASE_URL");

/** The developer's own database. Read to derive the test URL; never written to. */
export const developmentDatabaseUrl = requireEnv(PRESERVED_DEVELOPMENT_URL_KEY, SERVICES_HINT);

export const redisUrl = requireUrl("REDIS_URL");

function databaseNameOf(url: string): string {
  return new URL(url).pathname.replace(/^\//, "");
}

function withDatabaseName(url: string, name: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

export const developmentDatabaseName = databaseNameOf(developmentDatabaseUrl);

/** Overridable so two checkouts (or CI shards) can run side by side. */
export const integrationDatabaseName =
  process.env.BILLE_INTEGRATION_DATABASE ?? "bille_integration_test";

if (!SAFE_IDENTIFIER.test(integrationDatabaseName)) {
  throw new Error(
    `BILLE_INTEGRATION_DATABASE must match ${String(SAFE_IDENTIFIER)}; got "${integrationDatabaseName}".`,
  );
}

/*
 * The guard that makes this harness safe to run against a developer's machine:
 * if the two names ever coincide, `globalSetup` would drop the development
 * database on its first statement. Fail here instead, loudly, before any
 * connection is opened.
 */
if (integrationDatabaseName === developmentDatabaseName) {
  throw new Error(
    `Refusing to run: the integration database name ("${integrationDatabaseName}") is the ` +
      "development database. Set BILLE_INTEGRATION_DATABASE to something else.",
  );
}

/**
 * Connection used only to `CREATE DATABASE` / `DROP DATABASE`. It points at the
 * development database because that is the one URL we know exists — those two
 * statements are not run *against* its contents.
 */
export const maintenanceDatabaseUrl = developmentDatabaseUrl;

/** Where every integration test actually reads and writes. */
export const integrationDatabaseUrl = withDatabaseName(
  developmentDatabaseUrl,
  integrationDatabaseName,
);

// The side effect. Everything downstream — src/env.ts, src/db/client.ts,
// drizzle-kit — now resolves to the disposable database.
process.env.DATABASE_URL = integrationDatabaseUrl;
