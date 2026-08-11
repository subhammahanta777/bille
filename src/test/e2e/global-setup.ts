/**
 * The E2E "server": provisions a disposable database, seeds it, then execs
 * `next dev` as its own final process — this whole file *is*
 * `playwright.config.ts`'s `webServer.command`.
 *
 * Setup lives here rather than in Playwright's own `globalSetup` hook so
 * there is no dependency on the (undocumented, version-specific) ordering
 * between `globalSetup` and `webServer` startup — this script only starts
 * Next once the database is migrated and seeded, guaranteed, because it is
 * the one spawning it.
 *
 * Reuses the integration suite's own provisioning code (env.ts's URL
 * derivation + global-setup.ts's drop/create/migrate/ping-redis) against a
 * *different* disposable database name, so an E2E run never collides with a
 * concurrently running `vitest --config vitest.integration.config.mts`.
 */

// Must run before the dynamic imports below — env.ts reads this env var the
// first time it's imported. A static import would be hoisted ahead of this
// line, so both `env.ts` and `global-setup.ts` are imported dynamically.
process.env.BILLE_INTEGRATION_DATABASE ??= "bille_e2e_test";

import { spawn } from "node:child_process";
import path from "node:path";

const BIN = (name: string) => path.join(process.cwd(), "node_modules", ".bin", name);

function run(command: string, args: string[], extraEnv: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      env: { ...process.env, ...extraEnv },
    });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`))));
  });
}

async function main(): Promise<void> {
  const { integrationDatabaseUrl } = await import("../support/env");
  const { default: setupServices } = await import("../support/global-setup");

  // ponytail: drops+recreates the E2E database on every run instead of
  // reusing one across runs, and there's no signal handler to drop it again
  // on exit — the next run's drop-and-recreate is the cleanup. Fine for a
  // disposable local-only database; add a SIGTERM handler here if a bare
  // teardown without a following run is ever needed.
  await setupServices();
  await run(BIN("tsx"), ["src/db/seed.ts"], { DATABASE_URL: integrationDatabaseUrl });

  const port = process.env.PORT ?? "3100";
  const child = spawn(BIN("next"), ["dev", "-p", port], {
    stdio: "inherit",
    // No REDIS_URL: nothing connects to Redis any more. CRON_SECRET is left
    // unset too, so /api/cron 404s under E2E — background jobs are exercised
    // directly in the integration suite, not through the scheduler.
    env: { ...process.env, DATABASE_URL: integrationDatabaseUrl },
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
