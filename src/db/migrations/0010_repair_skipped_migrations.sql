-- Repair for two migrations that could never run.
--
-- drizzle-orm's migrator applies a migration only when its journal `when`
-- value is GREATER than the `created_at` of the most recently applied one. It
-- does not track migrations individually. The journal had 0008 (1786441740903)
-- and 0009 (1786459688290) stamped EARLIER than 0007 (1786467912308), so the
-- moment 0007 applied, both later migrations became permanently unreachable —
-- while `drizzle-kit migrate` still reported "migrations applied successfully"
-- on every deploy, because from its point of view there was nothing to do.
--
-- On production that left:
--   * documents.layout_template_key missing  -> EVERY document insert failed
--     with 42703, which is the "That could not be saved" release blocker.
--   * email_outbox missing                   -> the durable retry for outbound
--     mail could not record anything.
--   * rate_limit_windows missing             -> the login/signup throttle fell
--     into its fail-open branch on every attempt, so it was not throttling.
--
-- Everything below is idempotent, because this migration must be a no-op on
-- databases where 0008/0009 did apply (local development, the integration
-- suite, any environment provisioned before the journal went out of order).

ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "layout_template_key" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "email_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template" text NOT NULL,
	"payload" jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rate_limit_windows" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_outbox_next_attempt_at_idx" ON "email_outbox" USING btree ("next_attempt_at");
