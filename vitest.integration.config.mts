import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * The integration suite: real Postgres, real Redis, real Drizzle, real RBAC.
 *
 * It is a **separate** config from `vitest.config.mts` on purpose. The default
 * suite is pure logic and must stay fast and dependency-free; this one refuses
 * to start unless the docker-compose services are up, and it provisions and
 * drops its own database. The two never share a file: integration specs are
 * named `*.spec.ts`, which `vitest.config.mts` (`src/**\/*.test.ts`) does not
 * match, so `pnpm run test` cannot accidentally pull the database in.
 *
 * Run it with:
 *
 *   pnpm exec vitest run --config vitest.integration.config.mts
 *
 * See `src/test/README.md` for the full command set and what each stub does.
 */

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      /*
       * Framework-boundary stubs. Everything below the boundary — queries,
       * actions, the money engine, the RBAC matrix, the session store — is the
       * real module. Only the four specifiers Next.js implements with a
       * per-request AsyncLocalStorage are replaced, because outside a request
       * they throw on import or on call and there is nothing to assert about
       * that. `src/test/README.md` lists them and what each one does.
       */
      { find: /^server-only$/, replacement: fromRoot("./src/test/support/stubs/server-only.ts") },
      {
        find: /^next\/headers$/,
        replacement: fromRoot("./src/test/support/stubs/next-headers.ts"),
      },
      { find: /^next\/cache$/, replacement: fromRoot("./src/test/support/stubs/next-cache.ts") },
      {
        find: /^next\/navigation$/,
        replacement: fromRoot("./src/test/support/stubs/next-navigation.ts"),
      },
      { find: /^@\//, replacement: fromRoot("./src/") },
    ],
  },
  test: {
    environment: "node",
    include: ["src/test/integration/**/*.spec.ts"],
    globalSetup: ["src/test/support/global-setup.ts"],
    setupFiles: ["src/test/support/setup.ts"],
    /*
     * One process, one file at a time. Every spec truncates and reseeds the
     * shared integration database in `beforeEach`, so two files running at once
     * would pull the fixtures out from under each other. The concurrency that
     * matters — parallel *transactions* — is created explicitly inside the
     * numbering spec, against its own connection pool.
     */
    pool: "forks",
    maxWorkers: 1,
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 30_000,
    hookTimeout: 120_000,
    teardownTimeout: 60_000,
  },
});
