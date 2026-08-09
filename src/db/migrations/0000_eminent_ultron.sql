CREATE TYPE "public"."attachment_kind" AS ENUM('image', 'receipt', 'file');--> statement-breakpoint
CREATE TYPE "public"."audit_action" AS ENUM('created', 'updated', 'deleted', 'status_changed', 'sent', 'viewed', 'payment_recorded', 'payment_deleted', 'converted', 'login', 'logout');--> statement-breakpoint
CREATE TYPE "public"."document_status" AS ENUM('draft', 'sent', 'paid', 'unpaid', 'overdue', 'cancelled', 'accepted', 'declined');--> statement-breakpoint
CREATE TYPE "public"."document_type" AS ENUM('invoice', 'estimate', 'pro_forma', 'purchase_order', 'delivery_note', 'credit_note');--> statement-breakpoint
CREATE TYPE "public"."logo_placement" AS ENUM('header_left', 'header_center', 'header_right');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('bank_transfer', 'card', 'paypal', 'cash', 'cheque', 'direct_debit', 'other');--> statement-breakpoint
CREATE TYPE "public"."recurring_interval" AS ENUM('weekly', 'monthly', 'quarterly', 'yearly');--> statement-breakpoint
CREATE TYPE "public"."theme_scope" AS ENUM('account', 'document_type');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('owner', 'team_member', 'accountant');--> statement-breakpoint
CREATE TABLE "attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid,
	"expense_id" uuid,
	"kind" "attachment_kind" DEFAULT 'file' NOT NULL,
	"storage_path" text NOT NULL,
	"original_filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer,
	"height" integer,
	"checksum" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"uploaded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attachments_single_owner_ck" CHECK (("attachments"."document_id" is not null)::int + ("attachments"."expense_id" is not null)::int = 1)
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"user_id" uuid,
	"action" "audit_action" NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"summary" text,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brand_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"storage_path" text NOT NULL,
	"original_filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer,
	"height" integer,
	"placement" "logo_placement" DEFAULT 'header_left' NOT NULL,
	"render_width_pt" numeric(7, 2),
	"checksum" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"uploaded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_name" text NOT NULL,
	"contact_person" text,
	"email" text,
	"phone" text,
	"website" text,
	"billing_address_line1" text,
	"billing_address_line2" text,
	"billing_city" text,
	"billing_region" text,
	"billing_postal_code" text,
	"billing_country" text,
	"tax_number" text,
	"registration_number" text,
	"currency" text DEFAULT 'GBP' NOT NULL,
	"default_payment_terms_days" integer,
	"brand_asset_id" uuid,
	"notes" text,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_line_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"product_id" uuid,
	"description" text NOT NULL,
	"quantity" numeric(18, 6) DEFAULT '1' NOT NULL,
	"unit" text,
	"unit_price" numeric(18, 6) DEFAULT '0' NOT NULL,
	"discount_percent" numeric(9, 4) DEFAULT '0' NOT NULL,
	"tax_rate_percent" numeric(9, 4) DEFAULT '0' NOT NULL,
	"currency" text DEFAULT 'GBP' NOT NULL,
	"line_subtotal_amount" bigint DEFAULT 0 NOT NULL,
	"line_discount_amount" bigint DEFAULT 0 NOT NULL,
	"line_net_amount" bigint DEFAULT 0 NOT NULL,
	"line_tax_amount" bigint DEFAULT 0 NOT NULL,
	"line_total_amount" bigint DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_type" "document_type" NOT NULL,
	"client_id" uuid,
	"status" "document_status" DEFAULT 'draft' NOT NULL,
	"number" text,
	"sequence_value" integer,
	"sequence_period_key" text,
	"issue_date" date NOT NULL,
	"delivery_date" date,
	"due_date" date,
	"currency" text DEFAULT 'GBP' NOT NULL,
	"subtotal_amount" bigint DEFAULT 0 NOT NULL,
	"discount_total_amount" bigint DEFAULT 0 NOT NULL,
	"net_total_amount" bigint DEFAULT 0 NOT NULL,
	"tax_total_amount" bigint DEFAULT 0 NOT NULL,
	"total_amount" bigint DEFAULT 0 NOT NULL,
	"deposit_amount" bigint DEFAULT 0 NOT NULL,
	"deposit_percent" numeric(9, 4),
	"tax_breakdown" jsonb,
	"notes" text,
	"footer_text" text,
	"reference" text,
	"payment_instructions" text,
	"theme_id" uuid,
	"brand_asset_id" uuid,
	"converted_from_document_id" uuid,
	"recurring_invoice_id" uuid,
	"created_by_user_id" uuid,
	"sent_at" timestamp with time zone,
	"viewed_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"last_reminder_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor" text NOT NULL,
	"description" text,
	"expense_date" date NOT NULL,
	"category" text,
	"amount" bigint DEFAULT 0 NOT NULL,
	"tax_amount" bigint DEFAULT 0 NOT NULL,
	"tax_rate_percent" numeric(9, 4),
	"currency" text DEFAULT 'GBP' NOT NULL,
	"payment_method" "payment_method",
	"reference" text,
	"notes" text,
	"client_id" uuid,
	"is_billable" boolean DEFAULT false NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "numbering_sequences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_type" "document_type" NOT NULL,
	"period_key" text NOT NULL,
	"last_value" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "numbering_sequences_last_value_ck" CHECK ("numbering_sequences"."last_value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"currency" text DEFAULT 'GBP' NOT NULL,
	"paid_at" timestamp with time zone DEFAULT now() NOT NULL,
	"method" "payment_method" DEFAULT 'bank_transfer' NOT NULL,
	"reference" text,
	"notes" text,
	"recorded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"sku" text,
	"default_unit" text DEFAULT 'item' NOT NULL,
	"default_unit_price" bigint DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'GBP' NOT NULL,
	"default_tax_rate_percent" numeric(9, 4) DEFAULT '20' NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recurring_invoice_line_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recurring_invoice_id" uuid NOT NULL,
	"product_id" uuid,
	"description" text NOT NULL,
	"quantity" numeric(18, 6) DEFAULT '1' NOT NULL,
	"unit" text,
	"unit_price" numeric(18, 6) DEFAULT '0' NOT NULL,
	"discount_percent" numeric(9, 4) DEFAULT '0' NOT NULL,
	"tax_rate_percent" numeric(9, 4) DEFAULT '0' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recurring_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"client_id" uuid NOT NULL,
	"interval" "recurring_interval" DEFAULT 'monthly' NOT NULL,
	"interval_count" integer DEFAULT 1 NOT NULL,
	"start_date" date NOT NULL,
	"next_run_date" date NOT NULL,
	"last_run_date" date,
	"end_date" date,
	"max_occurrences" integer,
	"occurrences_generated" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"auto_send" boolean DEFAULT false NOT NULL,
	"currency" text DEFAULT 'GBP' NOT NULL,
	"due_in_days" integer DEFAULT 14 NOT NULL,
	"notes" text,
	"footer_text" text,
	"theme_id" uuid,
	"brand_asset_id" uuid,
	"last_generated_document_id" uuid,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"business_name" text DEFAULT '' NOT NULL,
	"legal_name" text,
	"contact_email" text,
	"contact_phone" text,
	"website" text,
	"address_line1" text,
	"address_line2" text,
	"city" text,
	"region" text,
	"postal_code" text,
	"country" text,
	"tax_number" text,
	"company_registration_number" text,
	"additional_tax_identifier" text,
	"bank_account_name" text,
	"bank_name" text,
	"bank_account_number" text,
	"bank_sort_code" text,
	"bank_iban" text,
	"bank_bic" text,
	"bank_address" text,
	"accepts_bank_transfer" boolean DEFAULT true NOT NULL,
	"accepts_card" boolean DEFAULT false NOT NULL,
	"accepts_paypal" boolean DEFAULT false NOT NULL,
	"accepts_cash" boolean DEFAULT false NOT NULL,
	"accepts_cheque" boolean DEFAULT false NOT NULL,
	"paypal_email" text,
	"card_payment_instructions" text,
	"payment_instructions" text,
	"default_currency" text DEFAULT 'GBP' NOT NULL,
	"default_locale" text DEFAULT 'en-GB' NOT NULL,
	"timezone" text DEFAULT 'Europe/London' NOT NULL,
	"fiscal_year_start_month" integer DEFAULT 4 NOT NULL,
	"fiscal_year_start_day" integer DEFAULT 6 NOT NULL,
	"default_tax_rate_percent" numeric(9, 4) DEFAULT '20' NOT NULL,
	"tax_rates" jsonb,
	"tax_note" text,
	"default_payment_terms_days" integer DEFAULT 14 NOT NULL,
	"default_notes" text,
	"default_footer_text" text,
	"default_theme_id" uuid,
	"default_brand_asset_id" uuid,
	"numbering_schemes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sender_name" text,
	"sender_email" text,
	"reply_to_email" text,
	"bcc_email" text,
	"document_email_subject_template" text,
	"document_email_body_template" text,
	"reminders_enabled" boolean DEFAULT false NOT NULL,
	"reminder_rules" jsonb,
	"reminder_subject_template" text,
	"reminder_body_template" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settings_singleton_ck" CHECK ("settings"."id" = 1),
	CONSTRAINT "settings_fiscal_year_start_ck" CHECK ("settings"."fiscal_year_start_month" between 1 and 12 and "settings"."fiscal_year_start_day" between 1 and 31)
);
--> statement-breakpoint
CREATE TABLE "themes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"primary_color" text DEFAULT '#0066cc' NOT NULL,
	"secondary_color" text DEFAULT '#f5f5f7' NOT NULL,
	"text_color" text DEFAULT '#1d1d1f' NOT NULL,
	"muted_text_color" text DEFAULT '#7a7a7a' NOT NULL,
	"background_color" text DEFAULT '#ffffff' NOT NULL,
	"border_color" text DEFAULT '#e0e0e0' NOT NULL,
	"table_header_background_color" text DEFAULT '#f5f5f7' NOT NULL,
	"table_header_text_color" text DEFAULT '#1d1d1f' NOT NULL,
	"totals_highlight_color" text DEFAULT '#f5f5f7' NOT NULL,
	"heading_font_family" text DEFAULT 'SF Pro Display, system-ui, -apple-system, sans-serif' NOT NULL,
	"body_font_family" text DEFAULT 'SF Pro Text, system-ui, -apple-system, sans-serif' NOT NULL,
	"base_font_size_pt" numeric(5, 2) DEFAULT '10' NOT NULL,
	"heading_font_size_pt" numeric(5, 2) DEFAULT '22' NOT NULL,
	"line_height" numeric(4, 2) DEFAULT '1.45' NOT NULL,
	"layout_template_key" text DEFAULT 'classic' NOT NULL,
	"logo_placement" "logo_placement",
	"brand_asset_id" uuid,
	"show_logo" boolean DEFAULT true NOT NULL,
	"show_delivery_date" boolean DEFAULT true NOT NULL,
	"show_due_date" boolean DEFAULT true NOT NULL,
	"show_unit_column" boolean DEFAULT true NOT NULL,
	"show_quantity_column" boolean DEFAULT true NOT NULL,
	"show_discount_column" boolean DEFAULT true NOT NULL,
	"show_tax_column" boolean DEFAULT true NOT NULL,
	"show_line_numbers" boolean DEFAULT false NOT NULL,
	"show_tax_breakdown" boolean DEFAULT true NOT NULL,
	"show_deposit_row" boolean DEFAULT true NOT NULL,
	"show_notes" boolean DEFAULT true NOT NULL,
	"show_payment_instructions" boolean DEFAULT true NOT NULL,
	"show_bank_details" boolean DEFAULT true NOT NULL,
	"show_client_tax_number" boolean DEFAULT true NOT NULL,
	"show_signature_block" boolean DEFAULT false NOT NULL,
	"show_page_numbers" boolean DEFAULT true NOT NULL,
	"label_overrides" jsonb,
	"footer_text" text,
	"thank_you_note" text,
	"payment_terms_text" text,
	"legal_disclaimer" text,
	"scope" "theme_scope" DEFAULT 'account' NOT NULL,
	"document_type" "document_type",
	"is_default" boolean DEFAULT false NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "themes_document_type_scope_ck" CHECK (("themes"."scope" = 'document_type') = ("themes"."document_type" is not null))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"hashed_password" text NOT NULL,
	"name" text NOT NULL,
	"role" "user_role" DEFAULT 'team_member' NOT NULL,
	"permissions" jsonb,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_brand_asset_id_brand_assets_id_fk" FOREIGN KEY ("brand_asset_id") REFERENCES "public"."brand_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_line_items" ADD CONSTRAINT "document_line_items_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_line_items" ADD CONSTRAINT "document_line_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_theme_id_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."themes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_brand_asset_id_brand_assets_id_fk" FOREIGN KEY ("brand_asset_id") REFERENCES "public"."brand_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_converted_from_document_id_documents_id_fk" FOREIGN KEY ("converted_from_document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_recurring_invoice_id_recurring_invoices_id_fk" FOREIGN KEY ("recurring_invoice_id") REFERENCES "public"."recurring_invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoice_line_items" ADD CONSTRAINT "recurring_invoice_line_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoice_line_items" ADD CONSTRAINT "recurring_invoice_line_items_parent_fk" FOREIGN KEY ("recurring_invoice_id") REFERENCES "public"."recurring_invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_theme_id_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."themes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_brand_asset_id_brand_assets_id_fk" FOREIGN KEY ("brand_asset_id") REFERENCES "public"."brand_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_last_generated_document_id_documents_id_fk" FOREIGN KEY ("last_generated_document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_default_theme_id_themes_id_fk" FOREIGN KEY ("default_theme_id") REFERENCES "public"."themes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_default_brand_asset_id_brand_assets_id_fk" FOREIGN KEY ("default_brand_asset_id") REFERENCES "public"."brand_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "themes" ADD CONSTRAINT "themes_brand_asset_id_brand_assets_id_fk" FOREIGN KEY ("brand_asset_id") REFERENCES "public"."brand_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachments_document_id_idx" ON "attachments" USING btree ("document_id","sort_order");--> statement-breakpoint
CREATE INDEX "attachments_expense_id_idx" ON "attachments" USING btree ("expense_id");--> statement-breakpoint
CREATE INDEX "attachments_uploaded_by_user_id_idx" ON "attachments" USING btree ("uploaded_by_user_id");--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_log_user_id_idx" ON "audit_log" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "audit_log_created_at_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_log_action_idx" ON "audit_log" USING btree ("action");--> statement-breakpoint
CREATE INDEX "brand_assets_uploaded_by_user_id_idx" ON "brand_assets" USING btree ("uploaded_by_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "brand_assets_single_default" ON "brand_assets" USING btree ("is_default") WHERE "brand_assets"."is_default";--> statement-breakpoint
CREATE INDEX "clients_company_name_idx" ON "clients" USING btree ("company_name");--> statement-breakpoint
CREATE INDEX "clients_email_idx" ON "clients" USING btree ("email");--> statement-breakpoint
CREATE INDEX "clients_is_archived_idx" ON "clients" USING btree ("is_archived");--> statement-breakpoint
CREATE INDEX "clients_brand_asset_id_idx" ON "clients" USING btree ("brand_asset_id");--> statement-breakpoint
CREATE INDEX "document_line_items_document_id_idx" ON "document_line_items" USING btree ("document_id","sort_order");--> statement-breakpoint
CREATE INDEX "document_line_items_product_id_idx" ON "document_line_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "documents_client_id_idx" ON "documents" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "documents_theme_id_idx" ON "documents" USING btree ("theme_id");--> statement-breakpoint
CREATE INDEX "documents_brand_asset_id_idx" ON "documents" USING btree ("brand_asset_id");--> statement-breakpoint
CREATE INDEX "documents_converted_from_idx" ON "documents" USING btree ("converted_from_document_id");--> statement-breakpoint
CREATE INDEX "documents_recurring_invoice_id_idx" ON "documents" USING btree ("recurring_invoice_id");--> statement-breakpoint
CREATE INDEX "documents_created_by_user_id_idx" ON "documents" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE INDEX "documents_status_idx" ON "documents" USING btree ("status");--> statement-breakpoint
CREATE INDEX "documents_document_type_idx" ON "documents" USING btree ("document_type");--> statement-breakpoint
CREATE INDEX "documents_issue_date_idx" ON "documents" USING btree ("issue_date");--> statement-breakpoint
CREATE INDEX "documents_due_date_idx" ON "documents" USING btree ("due_date");--> statement-breakpoint
CREATE INDEX "documents_type_status_issue_date_idx" ON "documents" USING btree ("document_type","status","issue_date");--> statement-breakpoint
CREATE INDEX "documents_number_idx" ON "documents" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "documents_type_number_unique" ON "documents" USING btree ("document_type","number") WHERE "documents"."number" is not null;--> statement-breakpoint
CREATE INDEX "expenses_expense_date_idx" ON "expenses" USING btree ("expense_date");--> statement-breakpoint
CREATE INDEX "expenses_category_idx" ON "expenses" USING btree ("category");--> statement-breakpoint
CREATE INDEX "expenses_client_id_idx" ON "expenses" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "expenses_created_by_user_id_idx" ON "expenses" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE INDEX "expenses_vendor_idx" ON "expenses" USING btree ("vendor");--> statement-breakpoint
CREATE UNIQUE INDEX "numbering_sequences_type_period_unique" ON "numbering_sequences" USING btree ("document_type","period_key");--> statement-breakpoint
CREATE INDEX "payments_document_id_idx" ON "payments" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "payments_paid_at_idx" ON "payments" USING btree ("paid_at");--> statement-breakpoint
CREATE INDEX "payments_method_idx" ON "payments" USING btree ("method");--> statement-breakpoint
CREATE INDEX "products_name_idx" ON "products" USING btree ("name");--> statement-breakpoint
CREATE INDEX "products_is_archived_idx" ON "products" USING btree ("is_archived");--> statement-breakpoint
CREATE UNIQUE INDEX "products_sku_unique" ON "products" USING btree ("sku") WHERE "products"."sku" is not null;--> statement-breakpoint
CREATE INDEX "recurring_invoice_line_items_parent_idx" ON "recurring_invoice_line_items" USING btree ("recurring_invoice_id","sort_order");--> statement-breakpoint
CREATE INDEX "recurring_invoice_line_items_product_id_idx" ON "recurring_invoice_line_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "recurring_invoices_client_id_idx" ON "recurring_invoices" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "recurring_invoices_theme_id_idx" ON "recurring_invoices" USING btree ("theme_id");--> statement-breakpoint
CREATE INDEX "recurring_invoices_brand_asset_id_idx" ON "recurring_invoices" USING btree ("brand_asset_id");--> statement-breakpoint
CREATE INDEX "recurring_invoices_last_generated_document_id_idx" ON "recurring_invoices" USING btree ("last_generated_document_id");--> statement-breakpoint
CREATE INDEX "recurring_invoices_created_by_user_id_idx" ON "recurring_invoices" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE INDEX "recurring_invoices_due_idx" ON "recurring_invoices" USING btree ("is_active","next_run_date");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "settings_default_theme_id_idx" ON "settings" USING btree ("default_theme_id");--> statement-breakpoint
CREATE INDEX "settings_default_brand_asset_id_idx" ON "settings" USING btree ("default_brand_asset_id");--> statement-breakpoint
CREATE INDEX "themes_scope_idx" ON "themes" USING btree ("scope","document_type");--> statement-breakpoint
CREATE INDEX "themes_brand_asset_id_idx" ON "themes" USING btree ("brand_asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "themes_single_account_default" ON "themes" USING btree ("is_default") WHERE "themes"."is_default" and "themes"."scope" = 'account';--> statement-breakpoint
CREATE UNIQUE INDEX "themes_single_document_type_default" ON "themes" USING btree ("document_type") WHERE "themes"."is_default" and "themes"."scope" = 'document_type';--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "users_role_idx" ON "users" USING btree ("role");