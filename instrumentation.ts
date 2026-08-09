/**
 * Next's documented boot hook (`register()`, called once per server
 * instance before it accepts requests) — see
 * `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/instrumentation.md`.
 *
 * This is the plumbing `src/lib/email/worker.ts` and
 * `src/lib/recurring/scheduler.ts` both documented as missing: every module
 * on the path to `sendEmail()`/`generateOne()` opens with `import
 * "server-only"`, which only resolves under Next's `react-server`
 * package-export condition — a condition only the Next server process sets.
 * Starting the workers here, instead of a standalone `tsx` script, puts them
 * inside that same process so the import graph resolves.
 *
 * Gated to the Node.js runtime (`register()` also runs under the Edge
 * runtime, which cannot open a `pg`/`ioredis` connection) and to a real
 * server boot (skips `next build`, which also loads this file).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const { startEmailWorker } = await import("@/lib/email/worker");
  const { startRecurringWorker } = await import("@/lib/recurring/worker");
  const { scheduleRecurringGeneration } = await import("@/lib/recurring/scheduler");
  const { startReminderScheduler } = await import("@/lib/reminders/queue");

  // Each start*/schedule* call already logs its own failure and resolves to
  // null/void rather than throwing (see each module's own doc comment) — a
  // missing Redis in local dev must not block the Next server from booting.
  await startEmailWorker().catch((error) => {
    console.error("[instrumentation] email worker did not start:", error);
  });
  await scheduleRecurringGeneration();
  await startRecurringWorker().catch((error) => {
    console.error("[instrumentation] recurring worker did not start:", error);
  });
  await startReminderScheduler();
}
