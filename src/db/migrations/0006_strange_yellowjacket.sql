ALTER TABLE "businesses" ADD COLUMN "stripe_customer_id" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "stripe_subscription_id" text;--> statement-breakpoint
-- Grandfather every business that existed before pricing did: they signed up
-- when the product made no promise of a free-tier cap, so they keep unlimited
-- issuing. Only accounts created after this migration start on `free`.
UPDATE "businesses" SET "plan" = 'paid' WHERE "plan" = 'free';
