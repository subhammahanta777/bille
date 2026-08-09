DROP INDEX "brand_assets_single_default";--> statement-breakpoint
DROP INDEX "themes_single_account_default";--> statement-breakpoint
DROP INDEX "themes_single_document_type_default";--> statement-breakpoint
CREATE UNIQUE INDEX "brand_assets_single_default" ON "brand_assets" USING btree ("business_id","is_default") WHERE "brand_assets"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "themes_single_account_default" ON "themes" USING btree ("business_id","is_default") WHERE "themes"."is_default" and "themes"."scope" = 'account';--> statement-breakpoint
CREATE UNIQUE INDEX "themes_single_document_type_default" ON "themes" USING btree ("business_id","document_type") WHERE "themes"."is_default" and "themes"."scope" = 'document_type';