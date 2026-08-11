/**
 * Development seed.
 *
 * Idempotent: every record is matched on a natural key (email, company name,
 * SKU, document number) and updated rather than duplicated, so `pnpm db:seed`
 * can be run repeatedly against the same database. Dates are relative to the
 * day it runs, so the dashboard always has something current, something
 * overdue, and something not yet due.
 *
 * Every total in here comes from `calculateDocumentTotals` — the same function
 * the application uses. Nothing is hand-computed, so the seeded figures are
 * exactly what the app would produce for the same input.
 */
import "./load-env";

import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { eq, sql as raw } from "drizzle-orm";

import { sanitizeSvg } from "../lib/brand/svg";
import { checksumOf } from "../lib/brand/validate";
import { calculateDocumentTotals, type LineItemInput } from "../lib/money/totals";
import { add, equals, fromMajor, multiply } from "../lib/money/money";
import { closeConnection, db, type Transaction } from "./client";
import { hashPassword } from "./password";
import {
  brandAssets,
  businesses,
  clients,
  documentLineItems,
  documents,
  expenses,
  numberingSequences,
  payments,
  products,
  recurringInvoiceLineItems,
  recurringInvoices,
  settings,
  themes,
  users,
  type DocumentStatus,
  type DocumentType,
  type NumberingScheme,
  type StoredTaxBreakdownRow,
} from "./schema";

const CURRENCY = "GBP";
const OWNER_EMAIL = "owner@bille.test";
const OWNER_PASSWORD = "password123";

/* -------------------------------------------------------------------------- */
/* Date helpers — calendar dates, no timezone maths                           */
/* -------------------------------------------------------------------------- */

const TODAY = new Date();

/** "YYYY-MM-DD" for `date` columns. */
function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function daysFromToday(days: number): string {
  const d = new Date(TODAY);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDate(d);
}

function instantDaysFromToday(days: number): Date {
  const d = new Date(TODAY);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

const YEAR = TODAY.getUTCFullYear();
const YY = String(YEAR).slice(-2);

/* -------------------------------------------------------------------------- */
/* Seed definitions                                                           */
/* -------------------------------------------------------------------------- */

interface SeedLine {
  /** Matches a product SKU below, when the line came from the catalogue. */
  sku?: string;
  description: string;
  quantity: string;
  unit: string;
  /** MAJOR units, e.g. "850.00". */
  unitPrice: string;
  discountPercent?: string;
  taxRatePercent: string;
}

interface SeedDocument {
  key: string;
  documentType: DocumentType;
  status: DocumentStatus;
  clientCompany: string;
  sequenceValue: number;
  issueDateOffset: number;
  dueDateOffset: number;
  deliveryDateOffset?: number;
  lines: SeedLine[];
  notes?: string;
  reference?: string;
  depositPercent?: string;
  /**
   * Fraction of the total already received, as a decimal *string* ("1" is paid
   * in full, "0.4" a 40% part payment). A string rather than a number because
   * it is fed to `multiply()`, which parses it with decimal.js — a JS float
   * literal would have already lost precision before the money engine saw it.
   */
  paidFraction?: string;
  paidDaysAfterIssue?: number;
}

const SEED_CLIENTS = [
  {
    companyName: "Northwind Analytics Ltd",
    contactPerson: "Priya Raman",
    email: "priya.raman@northwind-analytics.co.uk",
    phone: "+44 20 7946 0812",
    billingAddressLine1: "48 Clerkenwell Road",
    billingAddressLine2: "Third Floor",
    billingCity: "London",
    billingRegion: "Greater London",
    billingPostalCode: "EC1M 5PS",
    billingCountry: "GB",
    taxNumber: "GB 412 8899 03",
    registrationNumber: "09117742",
    currency: CURRENCY,
    defaultPaymentTermsDays: 14,
    notes: "Monthly retainer. Purchase order reference required on every invoice.",
  },
  {
    companyName: "Harbourside Roasters",
    contactPerson: "Tom Aldridge",
    email: "accounts@harboursideroasters.com",
    phone: "+44 117 496 2210",
    billingAddressLine1: "Unit 6, Gasferry Yard",
    billingCity: "Bristol",
    billingRegion: "Bristol",
    billingPostalCode: "BS1 6UN",
    billingCountry: "GB",
    taxNumber: "GB 288 4410 77",
    currency: CURRENCY,
    defaultPaymentTermsDays: 30,
    notes: "Prefers PDF by email, pays by bank transfer around the 5th.",
  },
  {
    companyName: "Merrow & Finch Architects",
    contactPerson: "Isabel Finch",
    email: "isabel@merrowfinch.co.uk",
    phone: "+44 161 850 3344",
    billingAddressLine1: "12 Booth Street",
    billingCity: "Manchester",
    billingPostalCode: "M2 4AW",
    billingCountry: "GB",
    taxNumber: "GB 730 1120 55",
    currency: CURRENCY,
    defaultPaymentTermsDays: 21,
    notes: "Slow payer — chase at day 30.",
  },
  {
    companyName: "Coldbrook Logistics",
    contactPerson: "Dan Whitaker",
    email: "d.whitaker@coldbrooklogistics.eu",
    phone: "+44 141 332 7708",
    billingAddressLine1: "Airport Business Park",
    billingAddressLine2: "Building 4",
    billingCity: "Glasgow",
    billingPostalCode: "PA3 2SW",
    billingCountry: "GB",
    taxNumber: "GB 552 0093 18",
    currency: CURRENCY,
    defaultPaymentTermsDays: 14,
    notes: "New client, first project delivered this quarter.",
  },
];

const SEED_PRODUCTS = [
  {
    sku: "CONSULT-DAY",
    name: "Consultancy day rate",
    description: "On-site or remote consultancy, billed per working day.",
    defaultUnit: "day",
    unitPriceMajor: "850.00",
    defaultTaxRatePercent: "20",
  },
  {
    sku: "DEV-HOUR",
    name: "Software development",
    description: "Application development and maintenance, billed hourly.",
    defaultUnit: "hour",
    unitPriceMajor: "110.00",
    defaultTaxRatePercent: "20",
  },
  {
    sku: "DESIGN-HOUR",
    name: "Interface design",
    description: "Product and interface design work, billed hourly.",
    defaultUnit: "hour",
    unitPriceMajor: "95.00",
    defaultTaxRatePercent: "20",
  },
  {
    sku: "SUPPORT-RETAINER",
    name: "Support retainer",
    description: "Monthly support and maintenance retainer, 10 hours included.",
    defaultUnit: "month",
    unitPriceMajor: "1250.00",
    defaultTaxRatePercent: "20",
  },
  {
    sku: "HOSTING-MTH",
    name: "Managed hosting",
    description: "Managed application hosting, monitoring and backups.",
    defaultUnit: "month",
    unitPriceMajor: "180.00",
    defaultTaxRatePercent: "20",
  },
  {
    sku: "TRAINING-HALFDAY",
    name: "Team training workshop",
    description: "Half-day training workshop for up to twelve attendees.",
    defaultUnit: "session",
    unitPriceMajor: "1400.00",
    defaultTaxRatePercent: "20",
  },
];

const SEED_DOCUMENTS: SeedDocument[] = [
  {
    key: "paid-northwind",
    documentType: "invoice",
    status: "paid",
    clientCompany: "Northwind Analytics Ltd",
    sequenceValue: 1,
    issueDateOffset: -96,
    dueDateOffset: -82,
    deliveryDateOffset: -100,
    reference: "PO-4471",
    lines: [
      {
        sku: "CONSULT-DAY",
        description: "Data platform review — four days on site",
        quantity: "4",
        unit: "day",
        unitPrice: "850.00",
        taxRatePercent: "20",
      },
      {
        sku: "DEV-HOUR",
        description: "Warehouse ingestion fixes",
        quantity: "18.5",
        unit: "hour",
        unitPrice: "110.00",
        taxRatePercent: "20",
      },
    ],
    notes: "Thank you for your business.",
    paidFraction: "1",
    paidDaysAfterIssue: 11,
  },
  {
    key: "paid-harbourside",
    documentType: "invoice",
    status: "paid",
    clientCompany: "Harbourside Roasters",
    sequenceValue: 2,
    issueDateOffset: -64,
    dueDateOffset: -34,
    lines: [
      {
        sku: "DESIGN-HOUR",
        description: "Packaging and web design refresh",
        quantity: "32",
        unit: "hour",
        unitPrice: "95.00",
        discountPercent: "10",
        taxRatePercent: "20",
      },
      {
        sku: "HOSTING-MTH",
        description: "Managed hosting — March",
        quantity: "1",
        unit: "month",
        unitPrice: "180.00",
        taxRatePercent: "20",
      },
    ],
    paidFraction: "1",
    paidDaysAfterIssue: 28,
  },
  {
    key: "overdue-merrow",
    documentType: "invoice",
    status: "overdue",
    clientCompany: "Merrow & Finch Architects",
    sequenceValue: 3,
    issueDateOffset: -58,
    dueDateOffset: -37,
    lines: [
      {
        sku: "DEV-HOUR",
        description: "Project portal — phase one build",
        quantity: "64",
        unit: "hour",
        unitPrice: "110.00",
        taxRatePercent: "20",
      },
      {
        sku: "TRAINING-HALFDAY",
        description: "Handover workshop for the studio team",
        quantity: "1",
        unit: "session",
        unitPrice: "1400.00",
        taxRatePercent: "20",
      },
    ],
    notes: "Payment is now past due. Please settle at your earliest convenience.",
  },
  {
    key: "overdue-coldbrook",
    documentType: "invoice",
    status: "overdue",
    clientCompany: "Coldbrook Logistics",
    sequenceValue: 4,
    issueDateOffset: -41,
    dueDateOffset: -27,
    lines: [
      {
        sku: "CONSULT-DAY",
        description: "Depot scheduling assessment",
        quantity: "2",
        unit: "day",
        unitPrice: "850.00",
        taxRatePercent: "20",
      },
    ],
    // Part-paid but still overdue: exercises the balance-outstanding path.
    paidFraction: "0.4",
    paidDaysAfterIssue: 20,
  },
  {
    key: "unpaid-northwind",
    documentType: "invoice",
    status: "unpaid",
    clientCompany: "Northwind Analytics Ltd",
    sequenceValue: 5,
    issueDateOffset: -6,
    dueDateOffset: 8,
    reference: "PO-4512",
    lines: [
      {
        sku: "SUPPORT-RETAINER",
        description: `Support retainer — ${TODAY.toLocaleString("en-GB", { month: "long" })}`,
        quantity: "1",
        unit: "month",
        unitPrice: "1250.00",
        taxRatePercent: "20",
      },
      {
        sku: "DEV-HOUR",
        description: "Additional development beyond retainer",
        quantity: "6.25",
        unit: "hour",
        unitPrice: "110.00",
        taxRatePercent: "20",
      },
    ],
  },
  {
    key: "sent-harbourside",
    documentType: "invoice",
    status: "sent",
    clientCompany: "Harbourside Roasters",
    sequenceValue: 6,
    issueDateOffset: -2,
    dueDateOffset: 28,
    lines: [
      {
        sku: "HOSTING-MTH",
        description: "Managed hosting — current month",
        quantity: "1",
        unit: "month",
        unitPrice: "180.00",
        taxRatePercent: "20",
      },
      {
        sku: "DESIGN-HOUR",
        description: "Seasonal campaign artwork",
        quantity: "11",
        unit: "hour",
        unitPrice: "95.00",
        taxRatePercent: "20",
      },
    ],
  },
  {
    key: "draft-coldbrook",
    documentType: "invoice",
    status: "draft",
    clientCompany: "Coldbrook Logistics",
    sequenceValue: 7,
    issueDateOffset: 0,
    dueDateOffset: 14,
    lines: [
      {
        sku: "DEV-HOUR",
        description: "Route optimisation prototype",
        quantity: "24",
        unit: "hour",
        unitPrice: "110.00",
        taxRatePercent: "20",
      },
    ],
    notes: "Draft — confirm scope with Dan before sending.",
  },
  {
    key: "estimate-merrow",
    documentType: "estimate",
    status: "sent",
    clientCompany: "Merrow & Finch Architects",
    sequenceValue: 1,
    issueDateOffset: -9,
    dueDateOffset: 21,
    depositPercent: "25",
    lines: [
      {
        sku: "DEV-HOUR",
        description: "Project portal — phase two build",
        quantity: "80",
        unit: "hour",
        unitPrice: "110.00",
        taxRatePercent: "20",
      },
      {
        sku: "DESIGN-HOUR",
        description: "Phase two interface design",
        quantity: "24",
        unit: "hour",
        unitPrice: "95.00",
        taxRatePercent: "20",
      },
    ],
    notes: "Estimate valid for 30 days. A 25% deposit is payable on acceptance.",
  },
];

const SEED_EXPENSES = [
  {
    vendor: "Hetzner Online GmbH",
    description: "Dedicated server and object storage",
    category: "Hosting",
    dayOffset: -21,
    amountMajor: "128.40",
    taxRatePercent: "20",
  },
  {
    vendor: "Great Western Railway",
    description: "Return to Bristol — Harbourside Roasters workshop",
    category: "Travel",
    dayOffset: -36,
    amountMajor: "94.60",
    taxRatePercent: "0",
  },
  {
    vendor: "Figma Inc.",
    description: "Design seats, annual",
    category: "Software",
    dayOffset: -54,
    amountMajor: "540.00",
    taxRatePercent: "20",
  },
  {
    vendor: "Charlton Accountancy",
    description: "Quarterly bookkeeping",
    category: "Professional fees",
    dayOffset: -12,
    amountMajor: "375.00",
    taxRatePercent: "20",
  },
];

const NUMBERING_SCHEMES: Record<DocumentType, NumberingScheme> = {
  invoice: { prefix: "INV", padding: 3, reset: "yearly", format: "{prefix}-{yy}-{seq}" },
  estimate: { prefix: "EST", padding: 3, reset: "yearly", format: "{prefix}-{yy}-{seq}" },
  pro_forma: { prefix: "PRO", padding: 3, reset: "yearly", format: "{prefix}-{yy}-{seq}" },
  purchase_order: { prefix: "PO", padding: 3, reset: "yearly", format: "{prefix}-{yy}-{seq}" },
  delivery_note: { prefix: "DN", padding: 3, reset: "yearly", format: "{prefix}-{yy}-{seq}" },
  credit_note: { prefix: "CN", padding: 3, reset: "yearly", format: "{prefix}-{yy}-{seq}" },
};

/** Renders a document number the same way the numbering module will. */
function formatNumber(documentType: DocumentType, sequenceValue: number): string {
  const scheme = NUMBERING_SCHEMES[documentType];
  return scheme.format
    .replace("{prefix}", scheme.prefix)
    .replace("{yyyy}", String(YEAR))
    .replace("{yy}", YY)
    .replace("{mm}", String(TODAY.getUTCMonth() + 1).padStart(2, "0"))
    .replace("{seq}", String(sequenceValue).padStart(scheme.padding, "0"));
}

/* -------------------------------------------------------------------------- */
/* Seed steps                                                                 */
/* -------------------------------------------------------------------------- */

const BUSINESS_NAME = "Rowe Studio";

/** The dev account's single tenant. Matched by name so re-seeding is idempotent. */
async function seedBusiness(tx: Transaction): Promise<string> {
  const existing = await tx.query.businesses.findFirst({
    where: (b, { eq: matches }) => matches(b.name, BUSINESS_NAME),
    columns: { id: true },
  });
  if (existing) return existing.id;

  const [created] = await tx
    .insert(businesses)
    .values({ name: BUSINESS_NAME })
    .returning({ id: businesses.id });
  if (!created) throw new Error("Failed to create the seed business.");
  return created.id;
}

async function seedOwner(tx: Transaction, businessId: string): Promise<string> {
  // Matched by lookup rather than ON CONFLICT: the uniqueness constraint is the
  // expression index on lower(email), which `onConflictDoUpdate` cannot target.
  const existing = await tx.query.users.findFirst({
    where: (u, { eq: matches }) => matches(u.email, OWNER_EMAIL),
    columns: { id: true },
  });

  const hashedPassword = await hashPassword(OWNER_PASSWORD);
  const values = {
    businessId,
    email: OWNER_EMAIL,
    hashedPassword,
    name: "Alex Rowe",
    role: "owner" as const,
    isActive: true,
    updatedAt: new Date(),
  };

  if (existing) {
    await tx.update(users).set(values).where(eq(users.id, existing.id));
    return existing.id;
  }

  const [created] = await tx.insert(users).values(values).returning({ id: users.id });
  if (!created) throw new Error("Failed to create the owner user.");
  return created.id;
}

/**
 * Mirrors the upload-root resolution in `src/lib/brand/storage.ts`
 * (`BILLE_UPLOAD_DIR`, falling back to `<repo>/uploads`, with a `brand/`
 * prefix). That module opens with `import "server-only"`, which throws
 * unconditionally outside Next's server bundler — including under `tsx`, which
 * is how this script runs — so the handful of lines that resolve a storage
 * path are duplicated here rather than imported.
 */
const SEED_UPLOAD_ROOT = path.resolve(
  process.env.BILLE_UPLOAD_DIR?.trim() || path.join(process.cwd(), "uploads"),
);
const SEED_BRAND_DIRECTORY = "brand";

/**
 * Seeds the account's first brand asset (§5.1.1 — a fresh install should not
 * ship documents with no logo). The mark is a plain SVG, built inline and put
 * through the real sanitiser — `sanitizeSvg` and `checksumOf` are both pure
 * (no `server-only`), so this doubles as a smoke test that the sanitiser
 * accepts ordinary, well-formed markup.
 */
async function seedBrandAsset(
  tx: Transaction,
  ownerId: string,
  businessId: string,
): Promise<string> {
  const name = "Finvoyce Default";

  const existing = await tx.query.brandAssets.findFirst({
    where: (b, { eq: matches }) => matches(b.name, name),
    columns: { id: true },
  });
  if (existing) return existing.id;

  const source =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="14" fill="#0066cc"/>' +
    '<text x="32" y="45" font-family="system-ui, sans-serif" font-size="34" ' +
    'font-weight="700" fill="#ffffff" text-anchor="middle">B</text>' +
    "</svg>";
  const sanitized = sanitizeSvg(source);
  const bytes = new TextEncoder().encode(sanitized.svg);

  const storagePath = `${SEED_BRAND_DIRECTORY}/${randomUUID()}.svg`;
  const absolute = path.resolve(SEED_UPLOAD_ROOT, storagePath);
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, bytes, { mode: 0o640 });

  const [created] = await tx
    .insert(brandAssets)
    .values({
      businessId,
      name,
      storagePath,
      originalFilename: "bille-default-logo.svg",
      mimeType: "image/svg+xml",
      byteSize: bytes.byteLength,
      width: sanitized.width,
      height: sanitized.height,
      placement: "header_left",
      checksum: checksumOf(bytes),
      isDefault: true,
      uploadedByUserId: ownerId,
    })
    .returning({ id: brandAssets.id });
  if (!created) throw new Error("Failed to create the default brand asset.");
  return created.id;
}

async function seedTheme(
  tx: Transaction,
  brandAssetId: string,
  businessId: string,
): Promise<string> {
  const name = "Finvoyce Default";
  const values = {
    businessId,
    name,
    description:
      "The house style: Action Blue as the only accent, ink-black text on white, hairline rules, no shadows.",
    primaryColor: "#0066cc",
    secondaryColor: "#f5f5f7",
    textColor: "#1d1d1f",
    mutedTextColor: "#7a7a7a",
    backgroundColor: "#ffffff",
    borderColor: "#e0e0e0",
    tableHeaderBackgroundColor: "#f5f5f7",
    tableHeaderTextColor: "#1d1d1f",
    totalsHighlightColor: "#f5f5f7",
    headingFontFamily: "SF Pro Display, system-ui, -apple-system, sans-serif",
    bodyFontFamily: "SF Pro Text, system-ui, -apple-system, sans-serif",
    baseFontSizePt: "10",
    headingFontSizePt: "22",
    lineHeight: "1.45",
    layoutTemplateKey: "classic",
    brandAssetId,
    scope: "account" as const,
    isDefault: true,
    isSystem: true,
    footerText: "Payment is due by the date shown above. Late payments may incur statutory interest.",
    thankYouNote: "Thank you for your business.",
    paymentTermsText: "Please quote the invoice number with your payment.",
    updatedAt: new Date(),
  };

  const existing = await tx.query.themes.findFirst({
    where: (t, { eq: matches }) => matches(t.name, name),
    columns: { id: true },
  });

  if (existing) {
    await tx.update(themes).set(values).where(eq(themes.id, existing.id));
    return existing.id;
  }

  const [created] = await tx.insert(themes).values(values).returning({ id: themes.id });
  if (!created) throw new Error("Failed to create the default theme.");
  return created.id;
}

async function seedSettings(
  tx: Transaction,
  themeId: string,
  brandAssetId: string,
  businessId: string,
): Promise<void> {
  const values = {
    businessId,
    businessName: BUSINESS_NAME,
    legalName: "Rowe Studio Ltd",
    contactEmail: "hello@rowestudio.co.uk",
    contactPhone: "+44 20 3608 1177",
    website: "https://rowestudio.co.uk",
    addressLine1: "27 Rivington Street",
    addressLine2: "Studio 4",
    city: "London",
    region: "Greater London",
    postalCode: "EC2A 3DU",
    country: "GB",
    taxNumber: "GB 341 5578 92",
    companyRegistrationNumber: "11824406",
    bankAccountName: "Rowe Studio Ltd",
    bankName: "Starling Bank",
    bankAccountNumber: "48210036",
    bankSortCode: "60-83-71",
    bankIban: "GB29 SRLG 6083 7148 2100 36",
    bankBic: "SRLGGB2L",
    acceptsBankTransfer: true,
    acceptsCard: true,
    acceptsPaypal: false,
    acceptsCash: false,
    acceptsCheque: false,
    cardPaymentInstructions: "A card payment link is included in the invoice email.",
    paymentInstructions:
      "Please pay by bank transfer using the details below, quoting the invoice number as the reference.",
    defaultCurrency: CURRENCY,
    defaultLocale: "en-GB",
    timezone: "Europe/London",
    fiscalYearStartMonth: 4,
    fiscalYearStartDay: 6,
    defaultTaxRatePercent: "20",
    taxRates: [
      { label: "Standard rate (20%)", percent: "20", isDefault: true },
      { label: "Reduced rate (5%)", percent: "5" },
      { label: "Zero rate (0%)", percent: "0" },
    ],
    defaultPaymentTermsDays: 14,
    defaultFooterText: "Rowe Studio Ltd · Registered in England & Wales · Company no. 11824406",
    defaultThemeId: themeId,
    defaultBrandAssetId: brandAssetId,
    numberingSchemes: NUMBERING_SCHEMES as unknown as Record<string, NumberingScheme>,
    senderName: "Rowe Studio",
    senderEmail: "invoices@rowestudio.co.uk",
    replyToEmail: "hello@rowestudio.co.uk",
    documentEmailSubjectTemplate: "{{documentTypeLabel}} {{number}} from {{businessName}}",
    documentEmailBodyTemplate:
      "Hello {{clientContact}},\n\nPlease find {{documentTypeLabel}} {{number}} attached, for {{total}}, due {{dueDate}}.\n\nThank you,\n{{businessName}}",
    remindersEnabled: true,
    reminderRules: [
      { offsetDays: -3, enabled: true },
      { offsetDays: 1, enabled: true },
      { offsetDays: 7, enabled: true },
      { offsetDays: 21, enabled: true },
    ],
    reminderSubjectTemplate: "Reminder: {{documentTypeLabel}} {{number}} is due {{dueDate}}",
    reminderBodyTemplate:
      "Hello {{clientContact}},\n\nThis is a reminder that {{documentTypeLabel}} {{number}} for {{total}} is due on {{dueDate}}.\n\nThank you,\n{{businessName}}",
    updatedAt: new Date(),
  };

  await tx
    .insert(settings)
    .values(values)
    .onConflictDoUpdate({ target: settings.businessId, set: values });
}

async function seedClients(tx: Transaction, businessId: string): Promise<Map<string, string>> {
  const byName = new Map<string, string>();

  for (const client of SEED_CLIENTS) {
    const existing = await tx.query.clients.findFirst({
      where: (c, { eq: matches }) => matches(c.companyName, client.companyName),
      columns: { id: true },
    });

    if (existing) {
      await tx
        .update(clients)
        .set({ ...client, businessId, updatedAt: new Date() })
        .where(eq(clients.id, existing.id));
      byName.set(client.companyName, existing.id);
      continue;
    }

    const [created] = await tx
      .insert(clients)
      .values({ ...client, businessId })
      .returning({ id: clients.id });
    if (!created) throw new Error(`Failed to create client ${client.companyName}.`);
    byName.set(client.companyName, created.id);
  }

  return byName;
}

async function seedProducts(tx: Transaction, businessId: string): Promise<Map<string, string>> {
  const bySku = new Map<string, string>();

  for (const product of SEED_PRODUCTS) {
    const values = {
      businessId,
      sku: product.sku,
      name: product.name,
      description: product.description,
      defaultUnit: product.defaultUnit,
      defaultUnitPrice: fromMajor(product.unitPriceMajor, CURRENCY).amount,
      currency: CURRENCY,
      defaultTaxRatePercent: product.defaultTaxRatePercent,
      updatedAt: new Date(),
    };

    const existing = await tx.query.products.findFirst({
      where: (p, { eq: matches }) => matches(p.sku, product.sku),
      columns: { id: true },
    });

    if (existing) {
      await tx.update(products).set(values).where(eq(products.id, existing.id));
      bySku.set(product.sku, existing.id);
      continue;
    }

    const [created] = await tx.insert(products).values(values).returning({ id: products.id });
    if (!created) throw new Error(`Failed to create product ${product.sku}.`);
    bySku.set(product.sku, created.id);
  }

  return bySku;
}

async function seedDocuments(
  tx: Transaction,
  clientIds: Map<string, string>,
  productIds: Map<string, string>,
  themeId: string,
  ownerId: string,
  businessId: string,
): Promise<void> {
  for (const seed of SEED_DOCUMENTS) {
    const clientId = clientIds.get(seed.clientCompany);
    if (!clientId) throw new Error(`Unknown client ${seed.clientCompany}.`);

    const number = formatNumber(seed.documentType, seed.sequenceValue);

    const lineInputs: LineItemInput[] = seed.lines.map((line) => ({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      taxRatePercent: line.taxRatePercent,
    }));

    const totals = calculateDocumentTotals({
      currency: CURRENCY,
      lines: lineInputs,
      deposit: seed.depositPercent ? { percent: seed.depositPercent } : undefined,
    });

    const taxBreakdown: StoredTaxBreakdownRow[] = totals.taxBreakdown.map((row) => ({
      ratePercent: row.ratePercent,
      netAmount: row.net.amount,
      taxAmount: row.tax.amount,
    }));

    const issueDate = daysFromToday(seed.issueDateOffset);
    const isDraft = seed.status === "draft";

    const documentValues = {
      businessId,
      documentType: seed.documentType,
      clientId,
      status: seed.status,
      number,
      sequenceValue: seed.sequenceValue,
      sequencePeriodKey: String(YEAR),
      issueDate,
      deliveryDate:
        seed.deliveryDateOffset === undefined ? null : daysFromToday(seed.deliveryDateOffset),
      dueDate: daysFromToday(seed.dueDateOffset),
      currency: CURRENCY,
      subtotalAmount: totals.subtotal.amount,
      discountTotalAmount: totals.discountTotal.amount,
      netTotalAmount: totals.netTotal.amount,
      taxTotalAmount: totals.taxTotal.amount,
      totalAmount: totals.total.amount,
      depositAmount: totals.deposit?.amount ?? 0,
      depositPercent: seed.depositPercent ?? null,
      taxBreakdown,
      notes: seed.notes ?? null,
      reference: seed.reference ?? null,
      themeId,
      createdByUserId: ownerId,
      sentAt: isDraft ? null : instantDaysFromToday(seed.issueDateOffset),
      paidAt:
        seed.status === "paid"
          ? instantDaysFromToday(seed.issueDateOffset + (seed.paidDaysAfterIssue ?? 0))
          : null,
      updatedAt: new Date(),
    };

    const existing = await tx.query.documents.findFirst({
      where: (d, { and, eq: matches }) =>
        and(matches(d.documentType, seed.documentType), matches(d.number, number)),
      columns: { id: true },
    });

    let documentId: string;
    if (existing) {
      await tx.update(documents).set(documentValues).where(eq(documents.id, existing.id));
      documentId = existing.id;
      // Lines and payments are rewritten wholesale — cheaper and more honest
      // than diffing, and the cascade keeps it consistent.
      await tx.delete(documentLineItems).where(eq(documentLineItems.documentId, documentId));
      await tx.delete(payments).where(eq(payments.documentId, documentId));
    } else {
      const [created] = await tx
        .insert(documents)
        .values(documentValues)
        .returning({ id: documents.id });
      if (!created) throw new Error(`Failed to create document ${number}.`);
      documentId = created.id;
    }

    await tx.insert(documentLineItems).values(
      seed.lines.map((line, index) => {
        const computed = totals.lines[index]!;
        return {
          documentId,
          productId: line.sku ? (productIds.get(line.sku) ?? null) : null,
          description: line.description,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.unitPrice,
          discountPercent: line.discountPercent ?? "0",
          taxRatePercent: line.taxRatePercent,
          currency: CURRENCY,
          lineSubtotalAmount: computed.gross.amount,
          lineDiscountAmount: computed.discount.amount,
          lineNetAmount: computed.net.amount,
          lineTaxAmount: computed.tax.amount,
          // `LineTotals` exposes gross/discount/net/tax only, so the line total
          // is derived — through `add()`, which asserts matching currencies and
          // the safe-integer ceiling, never through a bare `+`.
          lineTotalAmount: add(computed.net, computed.tax).amount,
          sortOrder: index,
        };
      }),
    );

    if (seed.paidFraction) {
      /*
       * The payment is a fraction of the document total, so it goes through
       * `multiply()` — decimal.js at 34 digits, rounded half-up to whole minor
       * units exactly once, by the same policy the rest of the product uses.
       * `total.amount * fraction` in plain JS would be an IEEE-754 double, and
       * `Math.round` rounds half toward +Infinity rather than half away from
       * zero, so the two disagree on a .5 remainder and on refunds.
       */
      const paid = multiply(totals.total, seed.paidFraction);
      const paidInFull = equals(paid, totals.total);

      await tx.insert(payments).values({
        businessId,
        documentId,
        amount: paid.amount,
        currency: CURRENCY,
        paidAt: instantDaysFromToday(seed.issueDateOffset + (seed.paidDaysAfterIssue ?? 0)),
        method: "bank_transfer",
        reference: `FT${String(seed.sequenceValue).padStart(4, "0")}${YY}`,
        notes: paidInFull ? "Paid in full." : "Part payment received.",
        recordedByUserId: ownerId,
      });
    }
  }
}

async function seedNumberingSequences(tx: Transaction, businessId: string): Promise<void> {
  const highest = new Map<DocumentType, number>();
  for (const seed of SEED_DOCUMENTS) {
    highest.set(
      seed.documentType,
      Math.max(highest.get(seed.documentType) ?? 0, seed.sequenceValue),
    );
  }

  for (const [documentType, lastValue] of highest) {
    await tx
      .insert(numberingSequences)
      .values({ businessId, documentType, periodKey: String(YEAR), lastValue })
      .onConflictDoUpdate({
        target: [
          numberingSequences.businessId,
          numberingSequences.documentType,
          numberingSequences.periodKey,
        ],
        // Never move a live sequence backwards, even when re-seeding.
        set: {
          lastValue: raw`greatest(${numberingSequences.lastValue}, ${lastValue})`,
          updatedAt: new Date(),
        },
      });
  }
}

async function seedRecurring(
  tx: Transaction,
  clientIds: Map<string, string>,
  productIds: Map<string, string>,
  themeId: string,
  ownerId: string,
  businessId: string,
): Promise<void> {
  const name = "Northwind — monthly support retainer";
  const clientId = clientIds.get("Northwind Analytics Ltd");
  if (!clientId) throw new Error("Northwind client missing.");

  const values = {
    businessId,
    name,
    clientId,
    interval: "monthly" as const,
    intervalCount: 1,
    startDate: daysFromToday(-96),
    nextRunDate: daysFromToday(24),
    lastRunDate: daysFromToday(-6),
    isActive: true,
    autoSend: false,
    currency: CURRENCY,
    dueInDays: 14,
    notes: "Generated automatically on the 1st. Check the PO reference before sending.",
    themeId,
    createdByUserId: ownerId,
    occurrencesGenerated: 4,
    updatedAt: new Date(),
  };

  const existing = await tx.query.recurringInvoices.findFirst({
    where: (r, { eq: matches }) => matches(r.name, name),
    columns: { id: true },
  });

  let recurringId: string;
  if (existing) {
    await tx.update(recurringInvoices).set(values).where(eq(recurringInvoices.id, existing.id));
    recurringId = existing.id;
    await tx
      .delete(recurringInvoiceLineItems)
      .where(eq(recurringInvoiceLineItems.recurringInvoiceId, recurringId));
  } else {
    const [created] = await tx
      .insert(recurringInvoices)
      .values(values)
      .returning({ id: recurringInvoices.id });
    if (!created) throw new Error("Failed to create the recurring invoice.");
    recurringId = created.id;
  }

  await tx.insert(recurringInvoiceLineItems).values([
    {
      recurringInvoiceId: recurringId,
      productId: productIds.get("SUPPORT-RETAINER") ?? null,
      description: "Support retainer — 10 hours included",
      quantity: "1",
      unit: "month",
      unitPrice: "1250.00",
      discountPercent: "0",
      taxRatePercent: "20",
      sortOrder: 0,
    },
    {
      recurringInvoiceId: recurringId,
      productId: productIds.get("HOSTING-MTH") ?? null,
      description: "Managed hosting",
      quantity: "1",
      unit: "month",
      unitPrice: "180.00",
      discountPercent: "0",
      taxRatePercent: "20",
      sortOrder: 1,
    },
  ]);
}

async function seedExpenses(tx: Transaction, ownerId: string, businessId: string): Promise<void> {
  for (const expense of SEED_EXPENSES) {
    const net = fromMajor(expense.amountMajor, CURRENCY);
    const taxTotals = calculateDocumentTotals({
      currency: CURRENCY,
      lines: [
        { quantity: "1", unitPrice: expense.amountMajor, taxRatePercent: expense.taxRatePercent },
      ],
    });

    const values = {
      businessId,
      vendor: expense.vendor,
      description: expense.description,
      expenseDate: daysFromToday(expense.dayOffset),
      category: expense.category,
      amount: net.amount,
      taxAmount: taxTotals.taxTotal.amount,
      taxRatePercent: expense.taxRatePercent,
      currency: CURRENCY,
      paymentMethod: "card" as const,
      createdByUserId: ownerId,
      updatedAt: new Date(),
    };

    const existing = await tx.query.expenses.findFirst({
      where: (e, { and, eq: matches }) =>
        and(matches(e.vendor, expense.vendor), matches(e.expenseDate, values.expenseDate)),
      columns: { id: true },
    });

    if (existing) {
      await tx.update(expenses).set(values).where(eq(expenses.id, existing.id));
    } else {
      await tx.insert(expenses).values(values);
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

async function main(): Promise<void> {
  await db.transaction(async (tx) => {
    const businessId = await seedBusiness(tx);
    const ownerId = await seedOwner(tx, businessId);
    const brandAssetId = await seedBrandAsset(tx, ownerId, businessId);
    const themeId = await seedTheme(tx, brandAssetId, businessId);
    await seedSettings(tx, themeId, brandAssetId, businessId);
    const clientIds = await seedClients(tx, businessId);
    const productIds = await seedProducts(tx, businessId);
    await seedDocuments(tx, clientIds, productIds, themeId, ownerId, businessId);
    await seedNumberingSequences(tx, businessId);
    await seedRecurring(tx, clientIds, productIds, themeId, ownerId, businessId);
    await seedExpenses(tx, ownerId, businessId);
  });

  const [counts] = await db.execute<{
    users: string;
    clients: string;
    products: string;
    documents: string;
    payments: string;
    expenses: string;
  }>(raw`
    select
      (select count(*) from users)::text as users,
      (select count(*) from clients)::text as clients,
      (select count(*) from products)::text as products,
      (select count(*) from documents)::text as documents,
      (select count(*) from payments)::text as payments,
      (select count(*) from expenses)::text as expenses
  `);

  console.log("Seed complete.");
  console.log(`  users      ${counts?.users}`);
  console.log(`  clients    ${counts?.clients}`);
  console.log(`  products   ${counts?.products}`);
  console.log(`  documents  ${counts?.documents}`);
  console.log(`  payments   ${counts?.payments}`);
  console.log(`  expenses   ${counts?.expenses}`);
  console.log(`\nSign in as ${OWNER_EMAIL} / ${OWNER_PASSWORD}`);
}

main()
  .then(() => closeConnection())
  .then(() => process.exit(0))
  .catch(async (error) => {
    console.error("Seed failed:", error);
    await closeConnection().catch(() => {});
    process.exit(1);
  });
