/**
 * Static reference data for the expenses module.
 *
 * Deliberately free of runtime imports from `@/db/schema` (the `PaymentMethod`
 * import below is type-only, and therefore erased): this module is imported by
 * client components, and pulling drizzle's pg-core into the browser bundle to
 * read an enum would be a poor trade.
 */

import type { PaymentMethod } from "@/db/schema";

/**
 * Suggested categories, offered as `<datalist>` hints rather than a closed set.
 * `expenses.category` is free text in the schema, and a business that files
 * under "Studio rent" should not have to pick "Other" — but the common cases
 * should be one keystroke away and spelled consistently so grouping works.
 */
export const EXPENSE_CATEGORY_SUGGESTIONS: readonly string[] = [
  "Advertising",
  "Bank charges",
  "Equipment",
  "Hosting",
  "Insurance",
  "Office",
  "Professional fees",
  "Rent and utilities",
  "Software",
  "Subcontractors",
  "Subsistence",
  "Training",
  "Travel",
  "Vehicle",
];

/**
 * Filter sentinel for rows whose `category` is null. A literal that cannot
 * collide with a real category, because a real one is trimmed non-empty text.
 */
export const UNCATEGORISED_FILTER_VALUE = "__none__";

/** Label used wherever a null category is displayed. */
export const UNCATEGORISED_LABEL = "Uncategorised";

/** Currencies offered in the editor. Any valid ISO 4217 code still validates. */
export const EXPENSE_CURRENCIES: readonly { code: string; label: string }[] = [
  { code: "GBP", label: "GBP — Pound sterling" },
  { code: "EUR", label: "EUR — Euro" },
  { code: "USD", label: "USD — US dollar" },
  { code: "AUD", label: "AUD — Australian dollar" },
  { code: "CAD", label: "CAD — Canadian dollar" },
  { code: "CHF", label: "CHF — Swiss franc" },
  { code: "DKK", label: "DKK — Danish krone" },
  { code: "INR", label: "INR — Indian rupee" },
  { code: "JPY", label: "JPY — Japanese yen" },
  { code: "NOK", label: "NOK — Norwegian krone" },
  { code: "NZD", label: "NZD — New Zealand dollar" },
  { code: "PLN", label: "PLN — Polish złoty" },
  { code: "SEK", label: "SEK — Swedish krona" },
  { code: "SGD", label: "SGD — Singapore dollar" },
  { code: "ZAR", label: "ZAR — South African rand" },
];

export const DEFAULT_EXPENSE_CURRENCY = "GBP";

/** Common VAT rates, offered as `<datalist>` hints on the rate field. */
export const TAX_RATE_SUGGESTIONS: readonly string[] = ["0", "5", "12.5", "20"];

export const DEFAULT_TAX_RATE_PERCENT = "20";

/** Payment methods, mirroring `payment_method` in the database enum. */
export const EXPENSE_PAYMENT_METHODS: readonly { value: PaymentMethod; label: string }[] = [
  { value: "card", label: "Card" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "direct_debit", label: "Direct debit" },
  { value: "cash", label: "Cash" },
  { value: "cheque", label: "Cheque" },
  { value: "paypal", label: "PayPal" },
  { value: "other", label: "Other" },
];

/**
 * The `payment_method` enum values as a tuple zod can consume. The `satisfies`
 * clause is the compile-time check that this list and the database enum have
 * not drifted apart.
 */
export const PAYMENT_METHOD_VALUES = [
  "bank_transfer",
  "card",
  "paypal",
  "cash",
  "cheque",
  "direct_debit",
  "other",
] as const satisfies readonly PaymentMethod[];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: "Bank transfer",
  card: "Card",
  paypal: "PayPal",
  cash: "Cash",
  cheque: "Cheque",
  direct_debit: "Direct debit",
  other: "Other",
};

/** Rows per page in the list view. */
export const EXPENSES_PAGE_SIZE = 50;
