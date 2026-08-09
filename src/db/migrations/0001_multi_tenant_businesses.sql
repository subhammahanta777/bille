-- Multi-tenant schema migration.
--
-- Staged and backward-safe for the live, populated database: every new
-- NOT NULL column is added nullable, backfilled, then constrained, in that
-- order, per table. A single "businesses" row is created up front and every
-- existing row across every touched table is attached to it, so nothing in
-- the current single-tenant dataset is orphaned.
--
-- Hand-written (not raw drizzle-kit output) to interleave the ADD COLUMN /
-- UPDATE / SET NOT NULL steps drizzle-kit itself cannot sequence — it only
-- emits the final-state DDL, which would fail outright against populated
-- tables. Corresponding snapshot: meta/0001_snapshot.json.

-- 1. The tenant table itself.
CREATE TABLE "businesses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"plan" text DEFAULT 'free' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- 2. Seed exactly one business for the existing single-tenant data, named
-- from the current settings row's business_name when it has one.
INSERT INTO "businesses" ("name")
SELECT coalesce(nullif((SELECT "business_name" FROM "settings" LIMIT 1), ''), 'My Business');
--> statement-breakpoint

-- 3. attachments: add, backfill, constrain, index.
ALTER TABLE "attachments" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "attachments" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "attachments" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "attachments_business_id_idx" ON "attachments" USING btree ("business_id");
--> statement-breakpoint

-- 4. audit_log: add, backfill, constrain, index.
ALTER TABLE "audit_log" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "audit_log" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "audit_log" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "audit_log_business_id_idx" ON "audit_log" USING btree ("business_id");
--> statement-breakpoint

-- 5. brand_assets: add, backfill, constrain, index.
ALTER TABLE "brand_assets" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "brand_assets" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "brand_assets" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "brand_assets_business_id_idx" ON "brand_assets" USING btree ("business_id");
--> statement-breakpoint

-- 6. clients: add, backfill, constrain, index.
ALTER TABLE "clients" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "clients" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "clients" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "clients_business_id_idx" ON "clients" USING btree ("business_id");
--> statement-breakpoint

-- 7. documents: add, backfill, constrain, index.
ALTER TABLE "documents" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "documents" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "documents_business_id_idx" ON "documents" USING btree ("business_id");
--> statement-breakpoint

-- 8. expenses: add, backfill, constrain, index.
ALTER TABLE "expenses" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "expenses" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "expenses_business_id_idx" ON "expenses" USING btree ("business_id");
--> statement-breakpoint

-- 9. numbering_sequences: add, backfill, constrain, then swap the uniqueness
-- constraint from (document_type, period_key) to
-- (business_id, document_type, period_key) — two tenants can both be on
-- "INV-001" now.
ALTER TABLE "numbering_sequences" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "numbering_sequences" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "numbering_sequences" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "numbering_sequences" ADD CONSTRAINT "numbering_sequences_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
DROP INDEX "numbering_sequences_type_period_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX "numbering_sequences_business_type_period_unique" ON "numbering_sequences" USING btree ("business_id","document_type","period_key");
--> statement-breakpoint

-- 10. payments: add, backfill, constrain, index.
ALTER TABLE "payments" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "payments" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "payments_business_id_idx" ON "payments" USING btree ("business_id");
--> statement-breakpoint

-- 11. products: add, backfill, constrain, index.
ALTER TABLE "products" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "products" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "products_business_id_idx" ON "products" USING btree ("business_id");
--> statement-breakpoint

-- 12. recurring_invoices: add, backfill, constrain, index.
ALTER TABLE "recurring_invoices" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "recurring_invoices" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "recurring_invoices" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "recurring_invoices_business_id_idx" ON "recurring_invoices" USING btree ("business_id");
--> statement-breakpoint

-- 13. settings: add, backfill, constrain — then convert the singleton
-- pattern to one row per tenant: business_id becomes the primary key and the
-- old integer id (pinned to 1 by a check constraint) is dropped entirely.
ALTER TABLE "settings" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "settings" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_singleton_ck";
--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_pkey";
--> statement-breakpoint
ALTER TABLE "settings" ADD PRIMARY KEY ("business_id");
--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "id";
--> statement-breakpoint

-- 14. themes: add, backfill, constrain, index.
ALTER TABLE "themes" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "themes" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "themes" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "themes" ADD CONSTRAINT "themes_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "themes_business_id_idx" ON "themes" USING btree ("business_id");
--> statement-breakpoint

-- 15. users: add, backfill, constrain, index.
ALTER TABLE "users" ADD COLUMN "business_id" uuid;
--> statement-breakpoint
UPDATE "users" SET "business_id" = (SELECT "id" FROM "businesses" LIMIT 1);
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "business_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "users_business_id_idx" ON "users" USING btree ("business_id");
