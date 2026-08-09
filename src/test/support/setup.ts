/**
 * `vitest.integration.config.mts`'s `setupFiles` entry — runs once per test
 * file, before that file's tests.
 *
 * `./env` must be the first import: it points `process.env.DATABASE_URL` at
 * the disposable database before `@/db/client` (pulled in by `./db-reset`) can
 * be evaluated and cache a pool against the wrong one.
 */
import "./env";

import { beforeEach } from "vitest";

import { resetDatabase } from "./db-reset";
import { signOut } from "./auth";

// ponytail: full truncate-and-reseed per test, not a transactional rollback
// per test. Simpler (no transaction handle to thread through every module
// under test) and fast enough at this fixture size; move to rollback-per-test
// if a spec ever needs to assert on in-flight, uncommitted state.
beforeEach(async () => {
  signOut();
  await resetDatabase();
});
