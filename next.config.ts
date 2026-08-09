import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit a self-contained `.next/standalone` server (only the node_modules
  // this app actually reaches, not the full tree) — see Dockerfile, which
  // copies just that output plus `.next/static` and `public` into the
  // runtime image instead of shipping node_modules wholesale.
  output: "standalone",
  // `bullmq` isn't on Next's default `serverExternalPackages` list (unlike
  // `puppeteer`/`sharp`, which are). Without this, the production build
  // bundles — and therefore statically resolves — bullmq's whole module
  // graph the moment any route reachable from `src/lib/email/queue.ts`'s
  // `await import("bullmq")` is traced, even though that import is dynamic
  // and guarded by try/catch at runtime. That graph requires `ioredis`,
  // an optional peer dependency this install does not carry, so the build
  // fails with `MODULE_NOT_FOUND` before the app ever runs. Externalizing
  // both packages makes Next leave them as native `require`s instead:
  // resolution is deferred to when `getEmailQueue()` actually calls
  // `import("bullmq")`, where the existing try/catch turns a missing
  // `ioredis` into a graceful fall-back to sending email inline.
  serverExternalPackages: ["bullmq", "ioredis"],
};

export default nextConfig;
