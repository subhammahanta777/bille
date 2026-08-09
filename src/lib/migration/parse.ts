/**
 * Turning cells into values.
 *
 * Everything a real export throws at an importer lives here: `£1.234,56`,
 * `(450.00)` for a credit, `12/03/2024` in either field order, `Past due`,
 * `Pro-forma`, `BACS`. The coercions are deliberately explicit and total —
 * every one returns `null` rather than a guess it cannot justify, and the row
 * parser turns that into a message naming the column.
 *
 * Pure: no database, no `server-only`. The wizard uses the same functions to
 * show a preview of the parsed values before anything is sent.
 *
 * Money never becomes a JS number here. Amounts come out as **major-unit
 * decimal strings** and are handed to `fromMajor` / `calculateDocumentTotals`
 * in `./derive.ts`, which are the only places a decimal turns into minor units.
 */

import type { DocumentStatus, DocumentType, PaymentMethod } from "@/db/schema";

import { fieldLabel, selectFields, type ColumnMapping, type MigrationField } from "./fields";

/* -------------------------------------------------------------------------- */
/* Primitive coercions                                                        */
/* -------------------------------------------------------------------------- */

/** Trim, then treat an empty cell as absent. */
export function text(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

/** Lowercased, whitespace-collapsed form used for matching natural keys. */
export function normaliseKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Document numbers match case-insensitively but keep their punctuation. */
export function normaliseNumberKey(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, " ");
}

/** Lowercase, letters and digits only — for matching enum-ish words. */
function token(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * A monetary or numeric cell as a plain decimal string in **major units**.
 *
 * Handles currency symbols and codes, thin/non-breaking spaces, accounting
 * parentheses for negatives, and both separator conventions:
 *
 *  - both separators present — the *later* one is the decimal point, so
 *    `1.234,56` and `1,234.56` both become `1234.56`;
 *  - one comma with one or two digits after it is a decimal point (`1,5`);
 *  - any other lone or repeated separator run is thousands grouping.
 *
 * The residual ambiguity is `1.234` / `1,234`: with three digits after a single
 * separator this reads the dot as a decimal point and the comma as grouping,
 * which is the English convention. The dry-run preview shows the parsed figure
 * for exactly this reason — an operator with a European export can see it
 * before a single row is written.
 */
export function parseDecimal(value: string | undefined): string | null {
  const raw = text(value);
  if (raw === undefined) return null;

  const negative = /^\(.*\)$/.test(raw) || /^[-−]/.test(raw.replace(/^[^\d(−-]*/, ""));
  const digitsOnly = raw.replace(/[^\d.,]/g, "");
  if (digitsOnly === "") return null;

  const lastDot = digitsOnly.lastIndexOf(".");
  const lastComma = digitsOnly.lastIndexOf(",");

  let normalised: string;
  if (lastDot !== -1 && lastComma !== -1) {
    const decimalAt = Math.max(lastDot, lastComma);
    const grouping = decimalAt === lastDot ? "," : ".";
    normalised = `${digitsOnly.slice(0, decimalAt).split(grouping).join("")}.${digitsOnly.slice(decimalAt + 1)}`;
  } else if (lastComma !== -1) {
    const decimals = digitsOnly.length - lastComma - 1;
    const single = digitsOnly.indexOf(",") === lastComma;
    normalised =
      single && decimals >= 1 && decimals <= 2
        ? `${digitsOnly.slice(0, lastComma)}.${digitsOnly.slice(lastComma + 1)}`
        : digitsOnly.split(",").join("");
  } else if (lastDot !== -1) {
    const single = digitsOnly.indexOf(".") === lastDot;
    normalised = single ? digitsOnly : digitsOnly.split(".").join("");
  } else {
    normalised = digitsOnly;
  }

  if (!/^\d+(\.\d+)?$/.test(normalised)) return null;
  // Strip a leading run of zeros so "0012.50" is a decimal, not a code.
  normalised = normalised.replace(/^0+(?=\d)/, "");
  if (Number(normalised) === 0) return negative ? "0" : "0";
  return negative ? `-${normalised}` : normalised;
}

/** A percentage cell: `20`, `20%`, `0.2` is *not* rewritten — 0.2 means 0.2%. */
export function parsePercent(value: string | undefined): string | null {
  const decimal = parseDecimal(value);
  if (decimal === null) return null;
  if (decimal.startsWith("-")) return null;
  const rounded = trimDecimals(decimal, 4);
  return Number(rounded) > 100 ? null : rounded;
}

/** Truncates (never rounds up) to at most `places` decimals. */
export function trimDecimals(value: string, places: number): string {
  const dot = value.indexOf(".");
  if (dot === -1) return value;
  const trimmed = value.slice(0, dot + 1 + places).replace(/\.$/, "");
  return trimmed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

/** A whole number, for payment terms. */
export function parseWholeNumber(value: string | undefined): number | null {
  const decimal = parseDecimal(value);
  if (decimal === null) return null;
  const rounded = Math.round(Number(decimal));
  return Number.isFinite(rounded) ? rounded : null;
}

/** Three-letter ISO currency code. */
export function parseCurrency(value: string | undefined): string | null {
  const raw = text(value);
  if (raw === undefined) return null;
  const code = raw.replace(/[^A-Za-z]/g, "").toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

/* -------------------------------------------------------------------------- */
/* Dates                                                                      */
/* -------------------------------------------------------------------------- */

export const DATE_ORDERS = ["dmy", "mdy"] as const;
export type DateOrder = (typeof DATE_ORDERS)[number];

export const DATE_ORDER_LABELS: Record<DateOrder, string> = {
  dmy: "Day first  31/12/2026",
  mdy: "Month first  12/31/2026",
};

export function isDateOrder(value: unknown): value is DateOrder {
  return typeof value === "string" && (DATE_ORDERS as readonly string[]).includes(value);
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isoFrom(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function expandYear(year: number): number {
  if (year >= 100) return year;
  // A two-digit year in a historical accounting export is this century unless
  // it is far enough ahead to be implausible.
  return year <= 69 ? 2000 + year : 1900 + year;
}

/**
 * A calendar date as `YYYY-MM-DD`, or null.
 *
 * ISO is recognised first and unconditionally; slash/dot/dash triples follow
 * `order`, except that a first component above 12 is unambiguously a day and a
 * four-digit first component is unambiguously a year.
 */
export function parseDate(value: string | undefined, order: DateOrder = "dmy"): string | null {
  const raw = text(value);
  if (raw === undefined) return null;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(raw);
  if (iso) return isoFrom(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const bigEndian = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})(?:[T ].*)?$/.exec(raw);
  if (bigEndian) return isoFrom(Number(bigEndian[1]), Number(bigEndian[2]), Number(bigEndian[3]));

  const triple = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})(?:[T ].*)?$/.exec(raw);
  if (triple) {
    const first = Number(triple[1]);
    const second = Number(triple[2]);
    const year = expandYear(Number(triple[3]));
    const dayFirst = order === "dmy" ? first <= 31 && second <= 12 : first > 12;
    return dayFirst ? isoFrom(year, second, first) : isoFrom(year, first, second);
  }

  // "12 March 2024", "12-Mar-24"
  const dayMonthName = /^(\d{1,2})[\s\-.]+([A-Za-z]+)[\s\-.,]+(\d{2,4})$/.exec(raw);
  if (dayMonthName) {
    const month = MONTH_NAMES[dayMonthName[2]!.toLowerCase()];
    if (month) return isoFrom(expandYear(Number(dayMonthName[3])), month, Number(dayMonthName[1]));
  }

  // "March 12, 2024"
  const monthNameDay = /^([A-Za-z]+)[\s\-.]+(\d{1,2})[\s\-.,]+(\d{2,4})$/.exec(raw);
  if (monthNameDay) {
    const month = MONTH_NAMES[monthNameDay[1]!.toLowerCase()];
    if (month) return isoFrom(expandYear(Number(monthNameDay[3])), month, Number(monthNameDay[2]));
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/* Enum-ish cells                                                             */
/* -------------------------------------------------------------------------- */

const STATUS_ALIASES: Record<string, DocumentStatus> = {
  paid: "paid", settled: "paid", complete: "paid", completed: "paid", closed: "paid", payed: "paid",
  unpaid: "unpaid", notpaid: "unpaid", open: "unpaid", outstanding: "unpaid", due: "unpaid",
  awaitingpayment: "unpaid", pending: "unpaid", partiallypaid: "unpaid", partpaid: "unpaid",
  partial: "unpaid", partlypaid: "unpaid",
  overdue: "overdue", pastdue: "overdue", late: "overdue", indefault: "overdue", expired: "overdue",
  sent: "sent", issued: "sent", delivered: "sent", emailed: "sent", viewed: "sent", published: "sent",
  draft: "draft", new: "draft", unissued: "draft", unsent: "draft",
  cancelled: "cancelled", canceled: "cancelled", void: "cancelled", voided: "cancelled",
  writtenoff: "cancelled", writeoff: "cancelled",
  accepted: "accepted", approved: "accepted", won: "accepted", agreed: "accepted",
  declined: "declined", rejected: "declined", lost: "declined", refused: "declined",
};

export function parseStatus(value: string | undefined): DocumentStatus | null {
  const raw = text(value);
  return raw === undefined ? null : (STATUS_ALIASES[token(raw)] ?? null);
}

const TYPE_ALIASES: Record<string, DocumentType> = {
  invoice: "invoice", inv: "invoice", salesinvoice: "invoice", taxinvoice: "invoice",
  invoices: "invoice", bill: "invoice",
  estimate: "estimate", est: "estimate", quote: "estimate", quotation: "estimate",
  proposal: "estimate", offer: "estimate",
  proforma: "pro_forma", proformainvoice: "pro_forma", pro: "pro_forma", pf: "pro_forma",
  purchaseorder: "purchase_order", po: "purchase_order", order: "purchase_order",
  deliverynote: "delivery_note", dn: "delivery_note", despatchnote: "delivery_note",
  dispatchnote: "delivery_note", packingslip: "delivery_note",
  creditnote: "credit_note", credit: "credit_note", creditmemo: "credit_note",
  cn: "credit_note", refund: "credit_note",
};

export function parseDocumentType(value: string | undefined): DocumentType | null {
  const raw = text(value);
  return raw === undefined ? null : (TYPE_ALIASES[token(raw)] ?? null);
}

const METHOD_ALIASES: Record<string, PaymentMethod> = {
  banktransfer: "bank_transfer", bank: "bank_transfer", transfer: "bank_transfer",
  bacs: "bank_transfer", wire: "bank_transfer", eft: "bank_transfer", sepa: "bank_transfer",
  faster: "bank_transfer", fasterpayments: "bank_transfer", ach: "bank_transfer",
  card: "card", creditcard: "card", debitcard: "card", visa: "card", mastercard: "card",
  amex: "card", stripe: "card",
  paypal: "paypal",
  cash: "cash",
  cheque: "cheque", check: "cheque",
  directdebit: "direct_debit", dd: "direct_debit", gocardless: "direct_debit",
  standingorder: "direct_debit",
};

/** Unrecognised but non-empty methods become "other" rather than failing a row. */
export function parsePaymentMethod(value: string | undefined): PaymentMethod | null {
  const raw = text(value);
  if (raw === undefined) return null;
  return METHOD_ALIASES[token(raw)] ?? "other";
}

const COUNTRY_NAMES: Record<string, string> = {
  unitedkingdom: "GB", uk: "GB", greatbritain: "GB", england: "GB", scotland: "GB", wales: "GB",
  northernireland: "GB", unitedstates: "US", unitedstatesofamerica: "US", usa: "US",
  ireland: "IE", eire: "IE", france: "FR", germany: "DE", deutschland: "DE", spain: "ES",
  espana: "ES", italy: "IT", italia: "IT", netherlands: "NL", holland: "NL", belgium: "BE",
  portugal: "PT", poland: "PL", polska: "PL", sweden: "SE", norway: "NO", denmark: "DK",
  finland: "FI", switzerland: "CH", austria: "AT", czechrepublic: "CZ", czechia: "CZ",
  slovakia: "SK", canada: "CA", australia: "AU", newzealand: "NZ", india: "IN",
  singapore: "SG", japan: "JP", southafrica: "ZA", uae: "AE", unitedarabemirates: "AE",
};

/** Two-letter ISO code, or a recognised country name mapped onto one. */
export function parseCountry(value: string | undefined): string | null {
  const raw = text(value);
  if (raw === undefined) return null;
  if (/^[A-Za-z]{2}$/.test(raw)) return raw.toUpperCase();
  return COUNTRY_NAMES[token(raw)] ?? null;
}

/* -------------------------------------------------------------------------- */
/* Row parsing                                                                */
/* -------------------------------------------------------------------------- */

export interface ParseOptions {
  dateOrder: DateOrder;
  /** Used when a row carries no currency of its own. */
  defaultCurrency: string;
}

export type ParseResult<T> =
  | { ok: true; value: T; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

export interface ParsedClientRow {
  companyName: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  website?: string;
  billingAddressLine1?: string;
  billingAddressLine2?: string;
  billingCity?: string;
  billingRegion?: string;
  billingPostalCode?: string;
  billingCountry?: string;
  taxNumber?: string;
  registrationNumber?: string;
  currency?: string;
  defaultPaymentTermsDays?: number;
  notes?: string;
}

/** Columns whose value is copied across verbatim once trimmed. */
const PLAIN_CLIENT_FIELDS = [
  "contactPerson",
  "phone",
  "website",
  "billingAddressLine1",
  "billingAddressLine2",
  "billingCity",
  "billingRegion",
  "billingPostalCode",
  "taxNumber",
  "registrationNumber",
  "notes",
] as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseClientRow(
  mapping: ColumnMapping,
  row: readonly string[],
  options: ParseOptions,
): ParseResult<ParsedClientRow> {
  const cells = selectFields("clients", mapping, row);
  const errors: string[] = [];
  const warnings: string[] = [];

  const companyName = text(cells.companyName);
  if (companyName === undefined) errors.push("Company name is empty.");
  if (companyName !== undefined && companyName.length > 200) {
    errors.push("Company name is longer than 200 characters.");
  }

  const value: ParsedClientRow = { companyName: companyName ?? "" };

  for (const key of PLAIN_CLIENT_FIELDS) {
    const cell = text(cells[key]);
    if (cell !== undefined) value[key] = cell.slice(0, 500);
  }

  const email = text(cells.email)?.toLowerCase();
  if (email !== undefined) {
    if (EMAIL_PATTERN.test(email)) value.email = email;
    else warnings.push(`"${email}" is not a usable email address; it was left out.`);
  }

  if (cells.billingCountry !== undefined) {
    const country = parseCountry(cells.billingCountry);
    if (country) value.billingCountry = country;
    else if (text(cells.billingCountry) !== undefined) {
      warnings.push(`Country "${text(cells.billingCountry)}" was not recognised; it was left out.`);
    }
  }

  if (cells.currency !== undefined) {
    const currency = parseCurrency(cells.currency);
    if (currency) value.currency = currency;
    else if (text(cells.currency) !== undefined) {
      warnings.push(`Currency "${text(cells.currency)}" is not a three-letter code; the account default is used.`);
    }
  }

  if (cells.defaultPaymentTermsDays !== undefined) {
    const days = parseWholeNumber(cells.defaultPaymentTermsDays);
    if (days !== null && days >= 0 && days <= 365) value.defaultPaymentTermsDays = days;
    else if (text(cells.defaultPaymentTermsDays) !== undefined) {
      warnings.push("Payment terms were not a number of days between 0 and 365; they were left out.");
    }
  }

  void options;

  return errors.length > 0
    ? { ok: false, errors, warnings }
    : { ok: true, value, warnings };
}

export interface ParsedDocumentRow {
  number: string;
  documentType: DocumentType;
  clientName?: string;
  clientEmail?: string;
  issueDate: string;
  dueDate?: string;
  deliveryDate?: string;
  currency: string;
  /** The status as written in the file, before payments are taken into account. */
  status: DocumentStatus;
  /** False when the file carried no status column and `status` was assumed. */
  statusGiven: boolean;
  description: string;
  /** Major-unit decimal strings, exactly as the file stated them. */
  figures: {
    total: string;
    netTotal?: string;
    discountTotal?: string;
    taxTotal?: string;
    taxRatePercent?: string;
    amountPaid?: string;
  };
  paidDate?: string;
  paymentMethod: PaymentMethod;
  reference?: string;
  notes?: string;
}

function required(
  cells: Partial<Record<MigrationField, string>>,
  key: MigrationField,
  errors: string[],
): string | undefined {
  const value = text(cells[key]);
  if (value === undefined) {
    errors.push(
      cells[key] === undefined
        ? `${fieldLabel("documents", key)} has no column mapped.`
        : `${fieldLabel("documents", key)} is empty.`,
    );
  }
  return value;
}

export function parseDocumentRow(
  mapping: ColumnMapping,
  row: readonly string[],
  options: ParseOptions,
): ParseResult<ParsedDocumentRow> {
  const cells = selectFields("documents", mapping, row);
  const errors: string[] = [];
  const warnings: string[] = [];

  const number = required(cells, "number", errors);
  const issueRaw = required(cells, "issueDate", errors);
  const totalRaw = required(cells, "total", errors);

  const issueDate = issueRaw === undefined ? null : parseDate(issueRaw, options.dateOrder);
  if (issueRaw !== undefined && issueDate === null) {
    errors.push(`Issue date "${issueRaw}" could not be read as a date.`);
  }

  const total = totalRaw === undefined ? null : parseDecimal(totalRaw);
  if (totalRaw !== undefined && total === null) {
    errors.push(`Gross total "${totalRaw}" could not be read as an amount.`);
  }

  let documentType: DocumentType = "invoice";
  if (text(cells.documentType) !== undefined) {
    const parsed = parseDocumentType(cells.documentType);
    if (parsed) documentType = parsed;
    else errors.push(`Document type "${text(cells.documentType)}" was not recognised.`);
  }

  let status: DocumentStatus = documentType === "invoice" || documentType === "credit_note" ? "unpaid" : "sent";
  let statusGiven = false;
  if (text(cells.status) !== undefined) {
    const parsed = parseStatus(cells.status);
    if (parsed) {
      status = parsed;
      statusGiven = true;
    } else {
      errors.push(`Status "${text(cells.status)}" was not recognised.`);
    }
  }

  const dueDate = readOptionalDate(cells.dueDate, "Due date", options, errors);
  const deliveryDate = readOptionalDate(cells.deliveryDate, "Delivery date", options, errors);
  const paidDate = readOptionalDate(cells.paidDate, "Date paid", options, errors);

  if (issueDate && dueDate && dueDate < issueDate) {
    errors.push("The due date is before the issue date.");
  }

  const currency = parseCurrency(cells.currency) ?? options.defaultCurrency;
  if (text(cells.currency) !== undefined && parseCurrency(cells.currency) === null) {
    warnings.push(`Currency "${text(cells.currency)}" is not a three-letter code; ${currency} was used.`);
  }

  const figures: ParsedDocumentRow["figures"] = { total: total ?? "0" };
  readOptionalAmount(cells.netTotal, "Net total", (v) => (figures.netTotal = v), errors);
  readOptionalAmount(cells.discountTotal, "Discount total", (v) => (figures.discountTotal = v), errors);
  readOptionalAmount(cells.taxTotal, "Tax total", (v) => (figures.taxTotal = v), errors);
  readOptionalAmount(cells.amountPaid, "Amount paid", (v) => (figures.amountPaid = v), errors);

  if (text(cells.taxRatePercent) !== undefined) {
    const rate = parsePercent(cells.taxRatePercent);
    if (rate === null) errors.push(`Tax rate "${text(cells.taxRatePercent)}" is not a percentage between 0 and 100.`);
    else figures.taxRatePercent = rate;
  }

  const clientName = text(cells.clientName);
  const clientEmailRaw = text(cells.clientEmail)?.toLowerCase();
  let clientEmail: string | undefined;
  if (clientEmailRaw !== undefined) {
    if (EMAIL_PATTERN.test(clientEmailRaw)) clientEmail = clientEmailRaw;
    else warnings.push(`"${clientEmailRaw}" is not a usable email address; the client was matched by name.`);
  }

  const paymentMethod = parsePaymentMethod(cells.paymentMethod) ?? "bank_transfer";

  if (errors.length > 0) return { ok: false, errors, warnings };

  return {
    ok: true,
    warnings,
    value: {
      number: number!,
      documentType,
      clientName,
      clientEmail,
      issueDate: issueDate!,
      dueDate,
      deliveryDate,
      currency,
      status,
      statusGiven,
      description: text(cells.description) ?? `${number!}`,
      figures,
      paidDate,
      paymentMethod,
      reference: text(cells.reference),
      notes: text(cells.notes),
    },
  };
}

function readOptionalDate(
  cell: string | undefined,
  label: string,
  options: ParseOptions,
  errors: string[],
): string | undefined {
  const raw = text(cell);
  if (raw === undefined) return undefined;
  const parsed = parseDate(raw, options.dateOrder);
  if (parsed === null) {
    errors.push(`${label} "${raw}" could not be read as a date.`);
    return undefined;
  }
  return parsed;
}

function readOptionalAmount(
  cell: string | undefined,
  label: string,
  assign: (value: string) => void,
  errors: string[],
): void {
  const raw = text(cell);
  if (raw === undefined) return;
  const parsed = parseDecimal(raw);
  if (parsed === null) {
    errors.push(`${label} "${raw}" could not be read as an amount.`);
    return;
  }
  assign(parsed);
}
