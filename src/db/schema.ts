/**
 * Finvoyce database schema.
 *
 * Conventions that every other module depends on — please read before querying:
 *
 * **Money.** Every monetary column is a `bigint` holding *integer minor units*
 * (pence, cents, fils) and is always paired with an ISO 4217 `currency` column
 * on the same row. They are declared `mode: "number"` because `src/lib/money`
 * models `Money.amount` as a JS `number` (a bigint cannot cross the React
 * Server Component boundary without a custom serializer, and 2^53 minor units
 * is ~90 trillion — far past any invoice this system will issue). The column
 * stays `bigint` in Postgres so the storage never silently truncates.
 *
 * **Rates and quantities.** Percentages and quantities are `numeric`, which
 * postgres.js hands back as a *string*. Feed those strings straight into
 * `calculateDocumentTotals` — it parses them with decimal.js. Never `Number()`
 * them on the way to a calculation.
 *
 * **Unit prices.** Line-item unit prices are `numeric(18, 6)` in *major* units,
 * not minor units, because real price lists contain sub-cent rates (£0.0125 per
 * API call). `LineItemInput.unitPrice` in `src/lib/money/totals.ts` takes major
 * units for exactly this reason. Product catalogue defaults are a plain
 * `bigint` minor-unit price, since a catalogue price is a real sellable price.
 *
 * **Dates.** Business dates (issue, due, delivery, expense) are `date` in
 * `mode: "string"` — they are calendar dates, not instants, and must not shift
 * with the server's timezone. Everything that is genuinely an instant is
 * `timestamp with time zone`.
 */

import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* -------------------------------------------------------------------------- */
/* Shared column helpers                                                      */
/* -------------------------------------------------------------------------- */

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

/** Integer minor units. Always store a `currency` column beside it. */
const moneyAmount = (name: string) => bigint(name, { mode: "number" });

/** ISO 4217 alphabetic code, e.g. "GBP". */
const currencyCode = (name = "currency") => text(name);

/** A percentage expressed out of 100: `20` means 20%. */
const percent = (name: string) => numeric(name, { precision: 9, scale: 4 });

/* -------------------------------------------------------------------------- */
/* Businesses (tenants)                                                       */
/* -------------------------------------------------------------------------- */

/**
 * One row per tenant. Every other table — except `sessions`, which derives
 * tenancy from `sessions.userId -> users.businessId`, and the two line-item
 * child tables, which are reached only via their parent's `documentId` /
 * `recurringInvoiceId` and inherit its tenancy — carries a `business_id`
 * foreign key back here.
 */
export const businesses = pgTable("businesses", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /**
   * Billing tier. `free` caps issued invoices per calendar month (see
   * `src/lib/billing/plan.ts`); `paid` lifts the cap. The cap is only enforced
   * when billing is actually wired up (`billingEnabled()` in `src/env.ts`), so
   * a deployment with no Stripe keys never locks anyone out — the tier is shown
   * and nudged, not enforced, until there is a way to pay.
   */
  plan: text("plan").notNull().default("free"),
  /** Set by the Stripe webhook once a subscription exists. Null on the free tier. */
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  createdAt: createdAt(),
});

/** FK to the owning tenant. Every multi-tenant table below gets exactly this. */
const businessId = () =>
  uuid("business_id")
    .notNull()
    .references(() => businesses.id, { onDelete: "cascade" });

/* -------------------------------------------------------------------------- */
/* Enums                                                                      */
/* -------------------------------------------------------------------------- */

export const userRoleEnum = pgEnum("user_role", ["owner", "team_member", "accountant"]);

export const documentTypeEnum = pgEnum("document_type", [
  "invoice",
  "estimate",
  "pro_forma",
  "purchase_order",
  "delivery_note",
  "credit_note",
]);

/**
 * `overdue` is *derived* (unpaid + due date in the past) but is also stored so
 * list views can filter on an index instead of a computed expression. The
 * status job in the invoice module is what keeps it true.
 */
export const documentStatusEnum = pgEnum("document_status", [
  "draft",
  "sent",
  "paid",
  "unpaid",
  "overdue",
  "cancelled",
  "accepted",
  "declined",
]);

export const recurringIntervalEnum = pgEnum("recurring_interval", [
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
]);

export const paymentMethodEnum = pgEnum("payment_method", [
  "bank_transfer",
  "card",
  "paypal",
  "cash",
  "cheque",
  "direct_debit",
  "other",
]);

export const logoPlacementEnum = pgEnum("logo_placement", [
  "header_left",
  "header_center",
  "header_right",
]);

/** A theme is either the account-wide default or the default for one type. */
export const themeScopeEnum = pgEnum("theme_scope", ["account", "document_type"]);

export const attachmentKindEnum = pgEnum("attachment_kind", ["image", "receipt", "file"]);

export const auditActionEnum = pgEnum("audit_action", [
  "created",
  "updated",
  "deleted",
  "status_changed",
  "sent",
  "viewed",
  "payment_recorded",
  "payment_deleted",
  "converted",
  "login",
  "logout",
]);

/* -------------------------------------------------------------------------- */
/* JSONB payload shapes                                                       */
/* -------------------------------------------------------------------------- */

/** One row of the per-rate VAT breakdown, frozen onto the document. */
export interface StoredTaxBreakdownRow {
  /** Canonical rate string, e.g. "20" or "5.5". */
  ratePercent: string;
  /** Taxable base, minor units. */
  netAmount: number;
  /** Tax due on that base, minor units. */
  taxAmount: number;
}

/** A configurable tax rate offered in the line-item editor. */
export interface TaxRateOption {
  label: string;
  percent: string;
  isDefault?: boolean;
}

/** Numbering scheme for one document type. */
export interface NumberingScheme {
  /** e.g. "INV". */
  prefix: string;
  /** Zero-padding width for the sequence value. */
  padding: number;
  /** When the sequence restarts at 1. */
  reset: "never" | "yearly" | "monthly";
  /** Template rendered to produce the number. Tokens: {prefix} {yy} {yyyy} {mm} {seq}. */
  format: string;
}

/** Reminder schedule: negative days are before the due date. */
export interface ReminderRule {
  /** Days relative to the due date. -3 = three days before, 7 = a week after. */
  offsetDays: number;
  enabled: boolean;
}

/**
 * Granular permission overrides for `team_member` users. `owner` implicitly has
 * everything; `accountant` is read-only plus exports. Missing key = denied.
 */
export interface UserPermissions {
  documentsCreate?: boolean;
  documentsEdit?: boolean;
  documentsDelete?: boolean;
  documentsSend?: boolean;
  clientsManage?: boolean;
  productsManage?: boolean;
  expensesManage?: boolean;
  paymentsManage?: boolean;
  settingsManage?: boolean;
  taxSettingsManage?: boolean;
  themesManage?: boolean;
  reportsView?: boolean;
  exportsRun?: boolean;
}

/** Per-document-type label overrides applied by a theme, e.g. { total: "Amount due" }. */
export type ThemeLabelOverrides = Record<string, string>;

/* -------------------------------------------------------------------------- */
/* Users and sessions                                                         */
/* -------------------------------------------------------------------------- */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    email: text("email").notNull(),
    /** bcrypt hash. See `src/db/password.ts` — auth must use the same helpers. */
    hashedPassword: text("hashed_password").notNull(),
    name: text("name").notNull(),
    role: userRoleEnum("role").notNull().default("team_member"),
    permissions: jsonb("permissions").$type<UserPermissions>(),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Case-insensitive uniqueness: nobody gets to register Owner@ and owner@.
    uniqueIndex("users_email_unique").on(sql`lower(${t.email})`),
    index("users_role_idx").on(t.role),
    index("users_business_id_idx").on(t.businessId),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    /** Opaque session id (the hashed half of the cookie token). */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [
    index("sessions_user_id_idx").on(t.userId),
    index("sessions_expires_at_idx").on(t.expiresAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* Clients                                                                    */
/* -------------------------------------------------------------------------- */

export const clients = pgTable(
  "clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    companyName: text("company_name").notNull(),
    contactPerson: text("contact_person"),
    email: text("email"),
    phone: text("phone"),
    website: text("website"),

    billingAddressLine1: text("billing_address_line1"),
    billingAddressLine2: text("billing_address_line2"),
    billingCity: text("billing_city"),
    billingRegion: text("billing_region"),
    billingPostalCode: text("billing_postal_code"),
    /** ISO 3166-1 alpha-2. */
    billingCountry: text("billing_country"),

    /** VAT / GST registration number. */
    taxNumber: text("tax_number"),
    /** Companies House / equivalent registration number. */
    registrationNumber: text("registration_number"),

    /** Default currency for documents raised against this client. */
    currency: currencyCode().notNull().default("GBP"),
    /** Overrides the account default payment terms when set. */
    defaultPaymentTermsDays: integer("default_payment_terms_days"),
    /** Optional per-client brand, for businesses trading under several names. */
    brandAssetId: uuid("brand_asset_id").references((): AnyPgColumn => brandAssets.id, {
      onDelete: "set null",
    }),

    notes: text("notes"),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("clients_company_name_idx").on(t.companyName),
    index("clients_email_idx").on(t.email),
    index("clients_is_archived_idx").on(t.isArchived),
    index("clients_brand_asset_id_idx").on(t.brandAssetId),
    index("clients_business_id_idx").on(t.businessId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Products / services catalogue                                              */
/* -------------------------------------------------------------------------- */

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    name: text("name").notNull(),
    description: text("description"),
    sku: text("sku"),
    /** "hour", "day", "item", "kg" — free text, shown on the line. */
    defaultUnit: text("default_unit").notNull().default("item"),
    /** Minor units, paired with `currency`. */
    defaultUnitPrice: moneyAmount("default_unit_price").notNull().default(0),
    currency: currencyCode().notNull().default("GBP"),
    defaultTaxRatePercent: percent("default_tax_rate_percent").notNull().default("20"),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("products_name_idx").on(t.name),
    index("products_is_archived_idx").on(t.isArchived),
    uniqueIndex("products_sku_unique").on(t.sku).where(sql`${t.sku} is not null`),
    index("products_business_id_idx").on(t.businessId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Brand assets and themes                                                    */
/* -------------------------------------------------------------------------- */

export const brandAssets = pgTable(
  "brand_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    /** Brand profile name — "Acme Ltd", "Acme Studio". */
    name: text("name").notNull(),
    /** Path within the configured upload root, never a public URL. */
    storagePath: text("storage_path").notNull(),
    originalFilename: text("original_filename").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    /** Null for SVG, which has no intrinsic pixel size. */
    width: integer("width"),
    height: integer("height"),
    placement: logoPlacementEnum("placement").notNull().default("header_left"),
    /** Rendered logo width on the document, in points. */
    renderWidthPt: numeric("render_width_pt", { precision: 7, scale: 2 }),
    /** SHA-256 of the bytes, so a re-upload of the same file is detectable. */
    checksum: text("checksum"),
    isDefault: boolean("is_default").notNull().default(false),
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("brand_assets_uploaded_by_user_id_idx").on(t.uploadedByUserId),
    index("brand_assets_business_id_idx").on(t.businessId),
    // At most one account-wide default logo.
    uniqueIndex("brand_assets_single_default").on(t.businessId, t.isDefault).where(sql`${t.isDefault}`),
  ],
);

export const themes = pgTable(
  "themes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    name: text("name").notNull(),
    description: text("description"),

    /* Colour palette — hex strings including the leading '#'. */
    primaryColor: text("primary_color").notNull().default("#0066cc"),
    secondaryColor: text("secondary_color").notNull().default("#f5f5f7"),
    textColor: text("text_color").notNull().default("#1d1d1f"),
    mutedTextColor: text("muted_text_color").notNull().default("#7a7a7a"),
    backgroundColor: text("background_color").notNull().default("#ffffff"),
    borderColor: text("border_color").notNull().default("#e0e0e0"),
    tableHeaderBackgroundColor: text("table_header_background_color").notNull().default("#f5f5f7"),
    tableHeaderTextColor: text("table_header_text_color").notNull().default("#1d1d1f"),
    totalsHighlightColor: text("totals_highlight_color").notNull().default("#f5f5f7"),

    /* Typography. */
    headingFontFamily: text("heading_font_family")
      .notNull()
      .default("SF Pro Display, system-ui, -apple-system, sans-serif"),
    bodyFontFamily: text("body_font_family")
      .notNull()
      .default("SF Pro Text, system-ui, -apple-system, sans-serif"),
    baseFontSizePt: numeric("base_font_size_pt", { precision: 5, scale: 2 })
      .notNull()
      .default("10"),
    headingFontSizePt: numeric("heading_font_size_pt", { precision: 5, scale: 2 })
      .notNull()
      .default("22"),
    lineHeight: numeric("line_height", { precision: 4, scale: 2 }).notNull().default("1.45"),

    /** Which of the built-in PDF layouts to render with. */
    layoutTemplateKey: text("layout_template_key").notNull().default("classic"),
    /** Overrides the brand asset's own placement when set. */
    logoPlacement: logoPlacementEnum("logo_placement"),
    brandAssetId: uuid("brand_asset_id").references(() => brandAssets.id, {
      onDelete: "set null",
    }),

    /* Field-visibility flags (Section 5.1.2). */
    showLogo: boolean("show_logo").notNull().default(true),
    showDeliveryDate: boolean("show_delivery_date").notNull().default(true),
    showDueDate: boolean("show_due_date").notNull().default(true),
    showUnitColumn: boolean("show_unit_column").notNull().default(true),
    showQuantityColumn: boolean("show_quantity_column").notNull().default(true),
    showDiscountColumn: boolean("show_discount_column").notNull().default(true),
    showTaxColumn: boolean("show_tax_column").notNull().default(true),
    showLineNumbers: boolean("show_line_numbers").notNull().default(false),
    showTaxBreakdown: boolean("show_tax_breakdown").notNull().default(true),
    showDepositRow: boolean("show_deposit_row").notNull().default(true),
    showNotes: boolean("show_notes").notNull().default(true),
    showPaymentInstructions: boolean("show_payment_instructions").notNull().default(true),
    showBankDetails: boolean("show_bank_details").notNull().default(true),
    showClientTaxNumber: boolean("show_client_tax_number").notNull().default(true),
    showSignatureBlock: boolean("show_signature_block").notNull().default(false),
    showPageNumbers: boolean("show_page_numbers").notNull().default(true),

    /** Custom labels, e.g. { "invoice": "Tax invoice", "total": "Amount due" }. */
    labelOverrides: jsonb("label_overrides").$type<ThemeLabelOverrides>(),

    /* Footer content. */
    footerText: text("footer_text"),
    thankYouNote: text("thank_you_note"),
    paymentTermsText: text("payment_terms_text"),
    legalDisclaimer: text("legal_disclaimer"),

    /**
     * `account` scope = the fallback for every document type.
     * `document_type` scope = the default for `documentType` specifically.
     * A document may still point at any theme directly, overriding both.
     */
    scope: themeScopeEnum("scope").notNull().default("account"),
    documentType: documentTypeEnum("document_type"),
    isDefault: boolean("is_default").notNull().default(false),
    /** Built-in themes cannot be deleted, only copied. */
    isSystem: boolean("is_system").notNull().default(false),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("themes_scope_idx").on(t.scope, t.documentType),
    index("themes_brand_asset_id_idx").on(t.brandAssetId),
    index("themes_business_id_idx").on(t.businessId),
    // One account-wide default...
    uniqueIndex("themes_single_account_default")
      .on(t.businessId, t.isDefault)
      .where(sql`${t.isDefault} and ${t.scope} = 'account'`),
    // ...and at most one default per document type.
    uniqueIndex("themes_single_document_type_default")
      .on(t.businessId, t.documentType)
      .where(sql`${t.isDefault} and ${t.scope} = 'document_type'`),
    // A document-type-scoped theme must say which type it is scoped to.
    check(
      "themes_document_type_scope_ck",
      sql`(${t.scope} = 'document_type') = (${t.documentType} is not null)`,
    ),
  ],
);

/* -------------------------------------------------------------------------- */
/* Documents                                                                  */
/* -------------------------------------------------------------------------- */

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    documentType: documentTypeEnum("document_type").notNull(),
    /**
     * Nullable so a draft can be started before a client is chosen. Every
     * issued (non-draft) document must have one — enforced in the send path,
     * not by the database, because drafts legitimately violate it.
     */
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "restrict" }),
    status: documentStatusEnum("status").notNull().default("draft"),

    /* Numbering. Allocated atomically from `numberingSequences`. */
    number: text("number"),
    /** The raw sequence value behind `number`, for continuity checks. */
    sequenceValue: integer("sequence_value"),
    /** Which sequence bucket the value came from: "2026", "2026-08" or "all". */
    sequencePeriodKey: text("sequence_period_key"),

    issueDate: date("issue_date", { mode: "string" }).notNull(),
    deliveryDate: date("delivery_date", { mode: "string" }),
    dueDate: date("due_date", { mode: "string" }),

    currency: currencyCode().notNull().default("GBP"),

    /* Totals, minor units, produced by calculateDocumentTotals(). */
    subtotalAmount: moneyAmount("subtotal_amount").notNull().default(0),
    discountTotalAmount: moneyAmount("discount_total_amount").notNull().default(0),
    netTotalAmount: moneyAmount("net_total_amount").notNull().default(0),
    taxTotalAmount: moneyAmount("tax_total_amount").notNull().default(0),
    totalAmount: moneyAmount("total_amount").notNull().default(0),
    depositAmount: moneyAmount("deposit_amount").notNull().default(0),
    /** Set when the deposit was requested as a percentage rather than a sum. */
    depositPercent: percent("deposit_percent"),
    /** Frozen per-rate VAT breakdown, so a reprint never re-derives it. */
    taxBreakdown: jsonb("tax_breakdown").$type<StoredTaxBreakdownRow[]>(),

    /* Free text. */
    notes: text("notes"),
    footerText: text("footer_text"),
    /** Client's own PO number or reference. */
    reference: text("reference"),
    /** Wording shown in place of the theme default, when overridden. */
    paymentInstructions: text("payment_instructions"),

    /* Branding overrides; null means inherit the theme resolution chain. */
    themeId: uuid("theme_id").references(() => themes.id, { onDelete: "set null" }),
    brandAssetId: uuid("brand_asset_id").references(() => brandAssets.id, {
      onDelete: "set null",
    }),
    /** Per-document layout override; null means use the theme's own layout. */
    layoutTemplateKey: text("layout_template_key"),

    /**
     * Estimate -> invoice, and credit note -> the invoice it credits. One
     * column serves both because the semantics are identical: "this document
     * was raised from that one".
     */
    convertedFromDocumentId: uuid("converted_from_document_id").references(
      (): AnyPgColumn => documents.id,
      { onDelete: "set null" },
    ),
    /** Set when this document was generated by a recurring definition. */
    recurringInvoiceId: uuid("recurring_invoice_id").references(
      (): AnyPgColumn => recurringInvoices.id,
      { onDelete: "set null" },
    ),

    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),

    sentAt: timestamp("sent_at", { withTimezone: true }),
    viewedAt: timestamp("viewed_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** Last automatic payment reminder sent, to avoid double-nagging. */
    lastReminderSentAt: timestamp("last_reminder_sent_at", { withTimezone: true }),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("documents_business_id_idx").on(t.businessId),
    index("documents_client_id_idx").on(t.clientId),
    index("documents_theme_id_idx").on(t.themeId),
    index("documents_brand_asset_id_idx").on(t.brandAssetId),
    index("documents_converted_from_idx").on(t.convertedFromDocumentId),
    index("documents_recurring_invoice_id_idx").on(t.recurringInvoiceId),
    index("documents_created_by_user_id_idx").on(t.createdByUserId),
    index("documents_status_idx").on(t.status),
    index("documents_document_type_idx").on(t.documentType),
    index("documents_issue_date_idx").on(t.issueDate),
    index("documents_due_date_idx").on(t.dueDate),
    // The shape every list view actually queries: one type, filtered by
    // status, newest issue date first.
    index("documents_type_status_issue_date_idx").on(t.documentType, t.status, t.issueDate),
    index("documents_number_idx").on(t.number),
    // Numbering continuity: a number is unique within its document type.
    uniqueIndex("documents_type_number_unique")
      .on(t.businessId, t.documentType, t.number)
      .where(sql`${t.number} is not null`),
  ],
);

export const documentLineItems = pgTable(
  "document_line_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    /** Snapshot source. Null once the catalogue entry is deleted, or for ad-hoc lines. */
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),

    description: text("description").notNull(),
    quantity: numeric("quantity", { precision: 18, scale: 6 }).notNull().default("1"),
    unit: text("unit"),
    /** MAJOR units, six decimal places — sub-cent unit prices stay exact. */
    unitPrice: numeric("unit_price", { precision: 18, scale: 6 }).notNull().default("0"),
    discountPercent: percent("discount_percent").notNull().default("0"),
    taxRatePercent: percent("tax_rate_percent").notNull().default("0"),

    currency: currencyCode().notNull().default("GBP"),
    /* Computed by calculateDocumentTotals(), minor units. */
    lineSubtotalAmount: moneyAmount("line_subtotal_amount").notNull().default(0),
    lineDiscountAmount: moneyAmount("line_discount_amount").notNull().default(0),
    lineNetAmount: moneyAmount("line_net_amount").notNull().default(0),
    lineTaxAmount: moneyAmount("line_tax_amount").notNull().default(0),
    lineTotalAmount: moneyAmount("line_total_amount").notNull().default(0),

    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("document_line_items_document_id_idx").on(t.documentId, t.sortOrder),
    index("document_line_items_product_id_idx").on(t.productId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Recurring invoices                                                         */
/* -------------------------------------------------------------------------- */

export const recurringInvoices = pgTable(
  "recurring_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    name: text("name").notNull(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),

    interval: recurringIntervalEnum("interval").notNull().default("monthly"),
    /** Every N intervals. 2 + "monthly" = every two months. */
    intervalCount: integer("interval_count").notNull().default(1),

    startDate: date("start_date", { mode: "string" }).notNull(),
    nextRunDate: date("next_run_date", { mode: "string" }).notNull(),
    lastRunDate: date("last_run_date", { mode: "string" }),
    /** Optional stop conditions. */
    endDate: date("end_date", { mode: "string" }),
    maxOccurrences: integer("max_occurrences"),
    occurrencesGenerated: integer("occurrences_generated").notNull().default(0),

    isActive: boolean("is_active").notNull().default(true),
    autoSend: boolean("auto_send").notNull().default(false),

    currency: currencyCode().notNull().default("GBP"),
    /** Due date offset applied to each generated invoice's issue date. */
    dueInDays: integer("due_in_days").notNull().default(14),
    notes: text("notes"),
    footerText: text("footer_text"),
    themeId: uuid("theme_id").references(() => themes.id, { onDelete: "set null" }),
    brandAssetId: uuid("brand_asset_id").references(() => brandAssets.id, {
      onDelete: "set null",
    }),

    lastGeneratedDocumentId: uuid("last_generated_document_id").references(
      (): AnyPgColumn => documents.id,
      { onDelete: "set null" },
    ),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("recurring_invoices_business_id_idx").on(t.businessId),
    index("recurring_invoices_client_id_idx").on(t.clientId),
    index("recurring_invoices_theme_id_idx").on(t.themeId),
    index("recurring_invoices_brand_asset_id_idx").on(t.brandAssetId),
    index("recurring_invoices_last_generated_document_id_idx").on(t.lastGeneratedDocumentId),
    index("recurring_invoices_created_by_user_id_idx").on(t.createdByUserId),
    // The scheduler's only query: active definitions due on or before today.
    index("recurring_invoices_due_idx").on(t.isActive, t.nextRunDate),
  ],
);

/**
 * Template lines for a recurring definition.
 *
 * A related table rather than a JSONB blob on `recurring_invoices`, for three
 * reasons. First, these rows are the same shape as `document_line_items` and
 * are edited by the same line-item editor — one shape, one set of validators,
 * one insert path. Second, they reference the product catalogue: a real foreign
 * key means deleting a product nulls the reference instead of leaving a
 * dangling id inside JSON that nothing can audit. Third, "which recurring
 * definitions still bill product X?" is a plain join here and a `jsonb_path`
 * scan otherwise. JSONB would only have won if the template were opaque, and it
 * is not.
 */
export const recurringInvoiceLineItems = pgTable(
  "recurring_invoice_line_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // The foreign key is declared below rather than inline: drizzle's derived
    // name for it is 67 characters, and Postgres silently truncates identifiers
    // at 63, which would make every future diff think the constraint changed.
    recurringInvoiceId: uuid("recurring_invoice_id").notNull(),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),

    description: text("description").notNull(),
    quantity: numeric("quantity", { precision: 18, scale: 6 }).notNull().default("1"),
    unit: text("unit"),
    /** MAJOR units, matching `document_line_items.unit_price`. */
    unitPrice: numeric("unit_price", { precision: 18, scale: 6 }).notNull().default("0"),
    discountPercent: percent("discount_percent").notNull().default("0"),
    taxRatePercent: percent("tax_rate_percent").notNull().default("0"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: "recurring_invoice_line_items_parent_fk",
      columns: [t.recurringInvoiceId],
      foreignColumns: [recurringInvoices.id],
    }).onDelete("cascade"),
    index("recurring_invoice_line_items_parent_idx").on(t.recurringInvoiceId, t.sortOrder),
    index("recurring_invoice_line_items_product_id_idx").on(t.productId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Payments                                                                   */
/* -------------------------------------------------------------------------- */

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    /** Minor units. Negative values represent refunds against the document. */
    amount: moneyAmount("amount").notNull(),
    currency: currencyCode().notNull().default("GBP"),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
    method: paymentMethodEnum("method").notNull().default("bank_transfer"),
    /** Bank reference, transaction id, cheque number. */
    reference: text("reference"),
    notes: text("notes"),
    recordedByUserId: uuid("recorded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("payments_business_id_idx").on(t.businessId),
    index("payments_document_id_idx").on(t.documentId),
    index("payments_paid_at_idx").on(t.paidAt),
    index("payments_method_idx").on(t.method),
    // Provider webhooks (PayPal IPN) retry until they see a 200 and carry no
    // other dedup key than their own transaction id. A plain unique
    // constraint on (document_id, reference) can't work — manually recorded
    // payments (bank transfer, cheque) routinely share or omit a reference —
    // so this is scoped to `method = 'paypal'` only, closing the
    // check-then-insert race in `recordVerifiedPayment` at the database
    // level instead of trusting the transaction's read to stay uncontested.
    uniqueIndex("payments_paypal_reference_unique_idx")
      .on(t.documentId, t.reference)
      .where(sql`${t.method} = 'paypal'`),
  ],
);

/* -------------------------------------------------------------------------- */
/* Expenses                                                                   */
/* -------------------------------------------------------------------------- */

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    vendor: text("vendor").notNull(),
    description: text("description"),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    category: text("category"),

    /** Net amount, minor units. */
    amount: moneyAmount("amount").notNull().default(0),
    /** Recoverable tax on the expense, minor units. */
    taxAmount: moneyAmount("tax_amount").notNull().default(0),
    taxRatePercent: percent("tax_rate_percent"),
    currency: currencyCode().notNull().default("GBP"),

    paymentMethod: paymentMethodEnum("payment_method"),
    reference: text("reference"),
    notes: text("notes"),

    /** Rebillable expenses can be attributed to a client. */
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    isBillable: boolean("is_billable").notNull().default(false),

    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("expenses_business_id_idx").on(t.businessId),
    index("expenses_expense_date_idx").on(t.expenseDate),
    index("expenses_category_idx").on(t.category),
    index("expenses_client_id_idx").on(t.clientId),
    index("expenses_created_by_user_id_idx").on(t.createdByUserId),
    index("expenses_vendor_idx").on(t.vendor),
  ],
);

/* -------------------------------------------------------------------------- */
/* Attachments                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Uploaded files hanging off a document (invoice images) or an expense
 * (receipts). The link lives here rather than as a `receipt_attachment_id` on
 * `expenses` so the ownership is one-directional — no circular foreign keys,
 * and an expense can carry more than one receipt page.
 */
export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "cascade" }),
    expenseId: uuid("expense_id").references(() => expenses.id, { onDelete: "cascade" }),

    kind: attachmentKindEnum("kind").notNull().default("file"),
    /** Path within the configured upload root, never a public URL. */
    storagePath: text("storage_path").notNull(),
    originalFilename: text("original_filename").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    width: integer("width"),
    height: integer("height"),
    checksum: text("checksum"),
    sortOrder: integer("sort_order").notNull().default(0),

    uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (t) => [
    index("attachments_business_id_idx").on(t.businessId),
    index("attachments_document_id_idx").on(t.documentId, t.sortOrder),
    index("attachments_expense_id_idx").on(t.expenseId),
    index("attachments_uploaded_by_user_id_idx").on(t.uploadedByUserId),
    check(
      "attachments_single_owner_ck",
      sql`(${t.documentId} is not null)::int + (${t.expenseId} is not null)::int = 1`,
    ),
  ],
);

/* -------------------------------------------------------------------------- */
/* Settings (one row per business)                                            */
/* -------------------------------------------------------------------------- */

export const settings = pgTable(
  "settings",
  {
    /** One row per tenant — `business_id` is both the FK and the primary key. */
    businessId: uuid("business_id")
      .primaryKey()
      .references(() => businesses.id, { onDelete: "cascade" }),

    /* Business details. */
    businessName: text("business_name").notNull().default(""),
    legalName: text("legal_name"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    website: text("website"),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    region: text("region"),
    postalCode: text("postal_code"),
    country: text("country"),

    /* Tax identifiers. */
    taxNumber: text("tax_number"),
    companyRegistrationNumber: text("company_registration_number"),
    /** Any additional identifier the jurisdiction wants on the document. */
    additionalTaxIdentifier: text("additional_tax_identifier"),

    /* Bank details for payment instructions. */
    bankAccountName: text("bank_account_name"),
    bankName: text("bank_name"),
    bankAccountNumber: text("bank_account_number"),
    bankSortCode: text("bank_sort_code"),
    bankIban: text("bank_iban"),
    bankBic: text("bank_bic"),
    bankAddress: text("bank_address"),

    /* Payment method availability. Credentials are never stored here. */
    acceptsBankTransfer: boolean("accepts_bank_transfer").notNull().default(true),
    acceptsCard: boolean("accepts_card").notNull().default(false),
    acceptsPaypal: boolean("accepts_paypal").notNull().default(false),
    acceptsCash: boolean("accepts_cash").notNull().default(false),
    acceptsCheque: boolean("accepts_cheque").notNull().default(false),
    paypalEmail: text("paypal_email"),
    cardPaymentInstructions: text("card_payment_instructions"),
    paymentInstructions: text("payment_instructions"),

    /* Locale and currency. */
    defaultCurrency: currencyCode("default_currency").notNull().default("GBP"),
    defaultLocale: text("default_locale").notNull().default("en-GB"),
    timezone: text("timezone").notNull().default("Europe/London"),

    /* Tax and fiscal year. */
    fiscalYearStartMonth: integer("fiscal_year_start_month").notNull().default(4),
    fiscalYearStartDay: integer("fiscal_year_start_day").notNull().default(6),
    defaultTaxRatePercent: percent("default_tax_rate_percent").notNull().default("20"),
    taxRates: jsonb("tax_rates").$type<TaxRateOption[]>(),
    /** Wording such as "Not VAT registered" or a reverse-charge notice. */
    taxNote: text("tax_note"),

    /* Document defaults. */
    defaultPaymentTermsDays: integer("default_payment_terms_days").notNull().default(14),
    defaultNotes: text("default_notes"),
    defaultFooterText: text("default_footer_text"),
    defaultThemeId: uuid("default_theme_id").references(() => themes.id, {
      onDelete: "set null",
    }),
    defaultBrandAssetId: uuid("default_brand_asset_id").references(() => brandAssets.id, {
      onDelete: "set null",
    }),

    /** Numbering scheme per document type, keyed by the document_type enum. */
    numberingSchemes: jsonb("numbering_schemes")
      .$type<Record<string, NumberingScheme>>()
      .notNull()
      .default(sql`'{}'::jsonb`),

    /* Email delivery. */
    senderName: text("sender_name"),
    senderEmail: text("sender_email"),
    replyToEmail: text("reply_to_email"),
    bccEmail: text("bcc_email"),
    documentEmailSubjectTemplate: text("document_email_subject_template"),
    documentEmailBodyTemplate: text("document_email_body_template"),

    /* Automatic payment reminders. */
    remindersEnabled: boolean("reminders_enabled").notNull().default(false),
    reminderRules: jsonb("reminder_rules").$type<ReminderRule[]>(),
    reminderSubjectTemplate: text("reminder_subject_template"),
    reminderBodyTemplate: text("reminder_body_template"),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("settings_default_theme_id_idx").on(t.defaultThemeId),
    index("settings_default_brand_asset_id_idx").on(t.defaultBrandAssetId),
    check(
      "settings_fiscal_year_start_ck",
      sql`${t.fiscalYearStartMonth} between 1 and 12 and ${t.fiscalYearStartDay} between 1 and 31`,
    ),
  ],
);

/* -------------------------------------------------------------------------- */
/* Numbering sequences                                                        */
/* -------------------------------------------------------------------------- */

/**
 * The allocator behind document numbers.
 *
 * One row per (business, document type, period bucket). Allocation is a single
 * `INSERT ... ON CONFLICT DO UPDATE SET last_value = last_value + 1 RETURNING`
 * statement, which takes a row lock and is therefore free of both gaps and
 * duplicates under concurrency. The unique index below is what makes that
 * upsert legal — do not drop it.
 *
 * `periodKey` is "all" for never-resetting schemes, "2026" for yearly, and
 * "2026-08" for monthly.
 */
export const numberingSequences = pgTable(
  "numbering_sequences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    documentType: documentTypeEnum("document_type").notNull(),
    periodKey: text("period_key").notNull(),
    lastValue: integer("last_value").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Unique per tenant, not globally: two businesses can both be on "INV-001".
    uniqueIndex("numbering_sequences_business_type_period_unique").on(
      t.businessId,
      t.documentType,
      t.periodKey,
    ),
    check("numbering_sequences_last_value_ck", sql`${t.lastValue} >= 0`),
  ],
);

/* -------------------------------------------------------------------------- */
/* Credential stores                                                          */
/* -------------------------------------------------------------------------- */

/**
 * SMTP transport settings, one row per tenant. Formerly a per-business file
 * under `.secrets/` — Render's filesystem is disposable, so anything written
 * there vanishes on redeploy. `password` is sealed with `MAIL_SECRET_KEY` the
 * same way the file it replaces was (see `src/lib/email/credential-store.ts`);
 * the `enc.v1.` prefix format written to this column is unchanged.
 */
export const smtpCredentials = pgTable("smtp_credentials", {
  businessId: uuid("business_id")
    .primaryKey()
    .references(() => businesses.id, { onDelete: "cascade" }),
  host: text("host").notNull(),
  port: integer("port").notNull(),
  secure: boolean("secure").notNull().default(false),
  username: text("username").notNull().default(""),
  /** Sealed with `MAIL_SECRET_KEY`; plaintext when no key is configured. */
  password: text("password").notNull().default(""),
  allowInvalidCertificate: boolean("allow_invalid_certificate").notNull().default(false),
  updatedAt: updatedAt(),
});

/**
 * The Xero OAuth app's Client ID / Client Secret, one row per tenant. Same
 * disposable-filesystem story as `smtpCredentials` above; see
 * `src/lib/integrations/xero/credential-store.ts`.
 */
export const xeroCredentials = pgTable("xero_credentials", {
  businessId: uuid("business_id")
    .primaryKey()
    .references(() => businesses.id, { onDelete: "cascade" }),
  clientId: text("client_id").notNull(),
  /** Sealed with `API_SECRET_KEY`; plaintext when no key is configured. */
  clientSecret: text("client_secret").notNull(),
  updatedAt: updatedAt(),
});

/**
 * The connected Xero organisation's OAuth token set, one row per tenant. See
 * `src/lib/integrations/xero/token-store.ts`.
 */
export const xeroTokens = pgTable("xero_tokens", {
  businessId: uuid("business_id")
    .primaryKey()
    .references(() => businesses.id, { onDelete: "cascade" }),
  /** Sealed with `API_SECRET_KEY`; plaintext when no key is configured. */
  accessToken: text("access_token").notNull(),
  /** Sealed with `API_SECRET_KEY`; plaintext when no key is configured. */
  refreshToken: text("refresh_token").notNull(),
  /** Epoch seconds. */
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  idToken: text("id_token"),
  tenantId: text("tenant_id").notNull(),
  tenantName: text("tenant_name").notNull(),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull(),
});

/**
 * Issued public-API tokens. Only the hash is ever stored — see
 * `src/lib/api/tokens.ts`. Formerly `.secrets/api-tokens.json`; see
 * `src/lib/api/token-store.ts`.
 */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    /** Last 4 characters of the raw token, so the owner can tell tokens apart in a list. */
    suffix: text("suffix").notNull(),
    scopes: jsonb("scopes").$type<string[]>().notNull(),
    createdAt: createdAt(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    index("api_tokens_business_id_idx").on(t.businessId),
    uniqueIndex("api_tokens_token_hash_unique").on(t.tokenHash),
  ],
);

/* -------------------------------------------------------------------------- */
/* Audit log                                                                  */
/* -------------------------------------------------------------------------- */

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: businessId(),
    /** Table name: "documents", "clients", "settings", ... */
    entityType: text("entity_type").notNull(),
    /** Text rather than uuid: kept loose so any future non-uuid-keyed table stays representable. */
    entityId: text("entity_id"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    action: auditActionEnum("action").notNull(),
    /** Changed columns only, not the whole row. */
    before: jsonb("before"),
    after: jsonb("after"),
    /** Human-readable one-liner for the activity feed. */
    summary: text("summary"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_log_business_id_idx").on(t.businessId),
    index("audit_log_entity_idx").on(t.entityType, t.entityId),
    index("audit_log_user_id_idx").on(t.userId),
    index("audit_log_created_at_idx").on(t.createdAt),
    index("audit_log_action_idx").on(t.action),
  ],
);

/* -------------------------------------------------------------------------- */
/* Infrastructure tables — no business owns these                             */
/* -------------------------------------------------------------------------- */

/**
 * Durable retry for outbound mail.
 *
 * `queueEmail()` sends inline and only writes a row here when that send
 * *fails*, so the happy path costs nothing extra. The cron endpoint
 * (`/api/cron`) drains the table on each run, which is what keeps the promise
 * this system has always made: **a transient SMTP outage must not lose an
 * invoice.**
 *
 * This replaces a BullMQ queue backed by Redis. The queue was correct for a
 * self-hosted node with its own Redis, but this app deploys to Render's free
 * plan against Upstash, where every command is metered and BullMQ's idle
 * polling alone consumed the entire monthly allowance. Postgres is already
 * here, already durable, and is not billed per command.
 *
 * Deliberately not scoped by `businessId`: platform mail (verification,
 * password reset) has no business, and the payload already carries whatever
 * scoping `sendEmail()` needs.
 */
export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** An `EmailTemplateName`. Text, not an enum: templates are a code concern and must not need a migration to add. */
    template: text("template").notNull(),
    /** `{ to, data, options }` — exactly what `sendEmail()` takes, already validated by `queueEmail()`. */
    payload: jsonb("payload").notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    /** When the drain may next try this row. Set by exponential backoff on each failure. */
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("email_outbox_next_attempt_at_idx").on(t.nextAttemptAt)],
);

/**
 * Fixed-window throttle counters for the two buckets where losing the count
 * is a security problem rather than an inconvenience: login and self-serve
 * signup.
 *
 * These lived in an in-process `Map`, on the stated assumption of "a
 * self-hosted single-node app". That assumption does not survive Render's
 * free plan, which sleeps the container after ~15 minutes of no traffic and
 * takes every counter with it — so credential-guessing only had to outlast
 * the idle timer to get a fresh budget. Postgres survives the sleep.
 *
 * High-volume, non-credential buckets (the landing preview, the API-token
 * quota) deliberately stay in memory — see `@/lib/auth/rate-limit`. A row
 * write per keystroke-debounced preview would recreate the metering problem
 * this whole change exists to remove.
 */
export const rateLimitWindows = pgTable("rate_limit_windows", {
  /** `${bucket}:${key}` — e.g. `login:user@example.com`, `signup:203.0.113.4`. */
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  /** When this window ends. A row whose `resetAt` has passed is treated as absent and overwritten. */
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

/* -------------------------------------------------------------------------- */
/* Inferred row types                                                         */
/* -------------------------------------------------------------------------- */

export type Business = typeof businesses.$inferSelect;
export type NewBusiness = typeof businesses.$inferInsert;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;
export type Client = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;
export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type BrandAsset = typeof brandAssets.$inferSelect;
export type NewBrandAsset = typeof brandAssets.$inferInsert;
export type Theme = typeof themes.$inferSelect;
export type NewTheme = typeof themes.$inferInsert;
export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;
export type DocumentLineItem = typeof documentLineItems.$inferSelect;
export type NewDocumentLineItem = typeof documentLineItems.$inferInsert;
export type RecurringInvoice = typeof recurringInvoices.$inferSelect;
export type NewRecurringInvoice = typeof recurringInvoices.$inferInsert;
export type RecurringInvoiceLineItem = typeof recurringInvoiceLineItems.$inferSelect;
export type NewRecurringInvoiceLineItem = typeof recurringInvoiceLineItems.$inferInsert;
export type Payment = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;
export type Expense = typeof expenses.$inferSelect;
export type NewExpense = typeof expenses.$inferInsert;
export type Attachment = typeof attachments.$inferSelect;
export type NewAttachment = typeof attachments.$inferInsert;
export type Settings = typeof settings.$inferSelect;
export type NewSettings = typeof settings.$inferInsert;
export type NumberingSequence = typeof numberingSequences.$inferSelect;
export type NewNumberingSequence = typeof numberingSequences.$inferInsert;
export type AuditLogEntry = typeof auditLog.$inferSelect;
export type NewAuditLogEntry = typeof auditLog.$inferInsert;
export type EmailOutboxRow = typeof emailOutbox.$inferSelect;
export type NewEmailOutboxRow = typeof emailOutbox.$inferInsert;
export type RateLimitWindow = typeof rateLimitWindows.$inferSelect;

export type UserRole = (typeof userRoleEnum.enumValues)[number];
export type DocumentType = (typeof documentTypeEnum.enumValues)[number];
export type DocumentStatus = (typeof documentStatusEnum.enumValues)[number];
export type RecurringInterval = (typeof recurringIntervalEnum.enumValues)[number];
export type PaymentMethod = (typeof paymentMethodEnum.enumValues)[number];
export type LogoPlacement = (typeof logoPlacementEnum.enumValues)[number];
export type ThemeScope = (typeof themeScopeEnum.enumValues)[number];
export type NumberingReset = NumberingScheme["reset"];
export type AttachmentKind = (typeof attachmentKindEnum.enumValues)[number];
export type AuditAction = (typeof auditActionEnum.enumValues)[number];

/** Statuses that mean "this document is money we are still owed". */
export const OPEN_INVOICE_STATUSES: readonly DocumentStatus[] = ["sent", "unpaid", "overdue"];

/* -------------------------------------------------------------------------- */
/* Relations — powers `db.query.*` with `with: { ... }`                       */
/* -------------------------------------------------------------------------- */

export const businessesRelations = relations(businesses, ({ many, one }) => ({
  users: many(users),
  clients: many(clients),
  products: many(products),
  brandAssets: many(brandAssets),
  themes: many(themes),
  documents: many(documents),
  recurringInvoices: many(recurringInvoices),
  payments: many(payments),
  expenses: many(expenses),
  attachments: many(attachments),
  numberingSequences: many(numberingSequences),
  auditEntries: many(auditLog),
  settings: one(settings, { fields: [businesses.id], references: [settings.businessId] }),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  business: one(businesses, { fields: [users.businessId], references: [businesses.id] }),
  sessions: many(sessions),
  documents: many(documents),
  payments: many(payments),
  expenses: many(expenses),
  auditEntries: many(auditLog),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const clientsRelations = relations(clients, ({ one, many }) => ({
  business: one(businesses, { fields: [clients.businessId], references: [businesses.id] }),
  brandAsset: one(brandAssets, {
    fields: [clients.brandAssetId],
    references: [brandAssets.id],
  }),
  documents: many(documents),
  recurringInvoices: many(recurringInvoices),
  expenses: many(expenses),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  business: one(businesses, { fields: [products.businessId], references: [businesses.id] }),
  lineItems: many(documentLineItems),
  recurringLineItems: many(recurringInvoiceLineItems),
}));

export const brandAssetsRelations = relations(brandAssets, ({ one, many }) => ({
  business: one(businesses, { fields: [brandAssets.businessId], references: [businesses.id] }),
  uploadedBy: one(users, {
    fields: [brandAssets.uploadedByUserId],
    references: [users.id],
  }),
  themes: many(themes),
  documents: many(documents),
}));

export const themesRelations = relations(themes, ({ one, many }) => ({
  business: one(businesses, { fields: [themes.businessId], references: [businesses.id] }),
  brandAsset: one(brandAssets, {
    fields: [themes.brandAssetId],
    references: [brandAssets.id],
  }),
  documents: many(documents),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  business: one(businesses, { fields: [documents.businessId], references: [businesses.id] }),
  client: one(clients, { fields: [documents.clientId], references: [clients.id] }),
  theme: one(themes, { fields: [documents.themeId], references: [themes.id] }),
  brandAsset: one(brandAssets, {
    fields: [documents.brandAssetId],
    references: [brandAssets.id],
  }),
  convertedFrom: one(documents, {
    fields: [documents.convertedFromDocumentId],
    references: [documents.id],
    relationName: "documentConversion",
  }),
  convertedTo: many(documents, { relationName: "documentConversion" }),
  recurringInvoice: one(recurringInvoices, {
    fields: [documents.recurringInvoiceId],
    references: [recurringInvoices.id],
    relationName: "recurringGeneratedDocuments",
  }),
  createdBy: one(users, {
    fields: [documents.createdByUserId],
    references: [users.id],
  }),
  lineItems: many(documentLineItems),
  payments: many(payments),
  attachments: many(attachments),
}));

export const documentLineItemsRelations = relations(documentLineItems, ({ one }) => ({
  document: one(documents, {
    fields: [documentLineItems.documentId],
    references: [documents.id],
  }),
  product: one(products, {
    fields: [documentLineItems.productId],
    references: [products.id],
  }),
}));

export const recurringInvoicesRelations = relations(recurringInvoices, ({ one, many }) => ({
  business: one(businesses, {
    fields: [recurringInvoices.businessId],
    references: [businesses.id],
  }),
  client: one(clients, {
    fields: [recurringInvoices.clientId],
    references: [clients.id],
  }),
  theme: one(themes, { fields: [recurringInvoices.themeId], references: [themes.id] }),
  brandAsset: one(brandAssets, {
    fields: [recurringInvoices.brandAssetId],
    references: [brandAssets.id],
  }),
  lastGeneratedDocument: one(documents, {
    fields: [recurringInvoices.lastGeneratedDocumentId],
    references: [documents.id],
    relationName: "recurringLastGenerated",
  }),
  generatedDocuments: many(documents, { relationName: "recurringGeneratedDocuments" }),
  lineItems: many(recurringInvoiceLineItems),
}));

export const recurringInvoiceLineItemsRelations = relations(
  recurringInvoiceLineItems,
  ({ one }) => ({
    recurringInvoice: one(recurringInvoices, {
      fields: [recurringInvoiceLineItems.recurringInvoiceId],
      references: [recurringInvoices.id],
    }),
    product: one(products, {
      fields: [recurringInvoiceLineItems.productId],
      references: [products.id],
    }),
  }),
);

export const paymentsRelations = relations(payments, ({ one }) => ({
  business: one(businesses, { fields: [payments.businessId], references: [businesses.id] }),
  document: one(documents, { fields: [payments.documentId], references: [documents.id] }),
  recordedBy: one(users, {
    fields: [payments.recordedByUserId],
    references: [users.id],
  }),
}));

export const expensesRelations = relations(expenses, ({ one, many }) => ({
  business: one(businesses, { fields: [expenses.businessId], references: [businesses.id] }),
  client: one(clients, { fields: [expenses.clientId], references: [clients.id] }),
  createdBy: one(users, {
    fields: [expenses.createdByUserId],
    references: [users.id],
  }),
  attachments: many(attachments),
}));

export const attachmentsRelations = relations(attachments, ({ one }) => ({
  business: one(businesses, { fields: [attachments.businessId], references: [businesses.id] }),
  document: one(documents, {
    fields: [attachments.documentId],
    references: [documents.id],
  }),
  expense: one(expenses, { fields: [attachments.expenseId], references: [expenses.id] }),
  uploadedBy: one(users, {
    fields: [attachments.uploadedByUserId],
    references: [users.id],
  }),
}));

export const settingsRelations = relations(settings, ({ one }) => ({
  business: one(businesses, { fields: [settings.businessId], references: [businesses.id] }),
  defaultTheme: one(themes, {
    fields: [settings.defaultThemeId],
    references: [themes.id],
  }),
  defaultBrandAsset: one(brandAssets, {
    fields: [settings.defaultBrandAssetId],
    references: [brandAssets.id],
  }),
}));

export const auditLogRelations = relations(auditLog, ({ one }) => ({
  business: one(businesses, { fields: [auditLog.businessId], references: [businesses.id] }),
  user: one(users, { fields: [auditLog.userId], references: [users.id] }),
}));
