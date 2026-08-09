import { defineConfig, devices } from "@playwright/test";

const PORT = process.env.PLAYWRIGHT_PORT ?? "3100";
const baseURL = `http://localhost:${PORT}`;

/**
 * Minimal browser E2E harness: real `next dev`, real disposable local
 * Postgres/Redis, real seeded data — no mocks.
 *
 * `*.e2e.ts` is a deliberately distinct suffix from the existing
 * `*.test.ts` (vitest.config.mts) and `*.spec.ts` (vitest.integration.config.mts)
 * globs, so this suite can never collide with either.
 *
 * `webServer.command` runs `src/test/e2e/global-setup.ts`, which provisions
 * the database, runs migrations, seeds it, and only then execs `next dev` —
 * see that file's comment for why setup lives there instead of in
 * Playwright's own `globalSetup` hook.
 *
 * Run with `pnpm test:e2e`. Local only — not wired into any CI config.
 */
export default defineConfig({
  testDir: "./src/test/e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node_modules/.bin/tsx src/test/e2e/global-setup.ts",
    url: baseURL,
    env: { PORT },
    // Always fresh: the draft-save regression spec (§ create-invoice-draft)
    // depends on a known, untouched seed state, not whatever a previous run
    // left behind.
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
