/**
 * Validation for the expense editor.
 *
 * Pure: zod, the money engine's currency metadata, and nothing else. The client
 * form imports the state types from here and the Server Action imports the
 * schema, so there is exactly one definition of what a valid expense is.
 */

import { z } from "zod";

import { minorUnitExponent } from "@/lib/money/currency";
import { toMajorString } from "@/lib/money/money";

import type { ExpenseTaxInput, ExpenseTaxMode } from "./amounts";
import { DEFAULT_EXPENSE_CURRENCY, DEFAULT_TAX_RATE_PERCENT, PAYMENT_METHOD_VALUES } from "./constants";
import { isIsoDate } from "./periods";

/* -------------------------------------------------------------------------- */
/* Field primitives                                                           */
/* -------------------------------------------------------------------------- */

const AMOUNT_PATTERN = /^\d{1,15}(\.\d{1,6})?$/;
const RATE_PATTERN = /^\d{1,3}(\.\d{1,4})?$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Accepts what people actually paste off a receipt — "£1,234.50", "1 234.50" —
 * and hands the schema a bare decimal. Nothing is rounded here; that is the
 * money engine's job.
 */
export function normalizeAmountInput(value: string): string {
  return value
    .trim()
    .replace(/[\s, ]/g, "")
    .replace(/^[£$€¥]/, "")
    .replace(/^\+/, "");
}

const requiredText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be ${max} characters or fewer.`);

/** Optional free text: blank collapses to null so the column stays clean. */
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .transform((value) => (value === "" ? null : value));

const amountField = (label: string) =>
  z
    .string()
    .transform(normalizeAmountInput)
    .refine((value) => value !== "", `${label} is required.`)
    .refine(
      (value) => AMOUNT_PATTERN.test(value),
      `${label} must be a number, for example 128.40.`,
    );

/* -------------------------------------------------------------------------- */
/* The expense schema                                                         */
/* -------------------------------------------------------------------------- */

export const TAX_MODES = ["rate", "amount"] as const satisfies readonly ExpenseTaxMode[];

export const expenseInputSchema = z
  .object({
    vendor: requiredText(200, "Vendor"),
    description: optionalText(2000, "Description"),
    expenseDate: z
      .string()
      .trim()
      .refine((value) => isIsoDate(value), "Enter a valid date."),
    category: optionalText(80, "Category"),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .refine((value) => CURRENCY_PATTERN.test(value), "Choose a currency."),
    amount: amountField("Amount"),
    taxMode: z.enum(TAX_MODES),
    /* Only one of the two below is read, decided by `taxMode`. */
    taxRatePercent: z.string().trim().default(DEFAULT_TAX_RATE_PERCENT),
    taxAmount: z.string().default("0"),
    paymentMethod: z
      .string()
      .trim()
      .transform((value) => (value === "" ? null : value))
      .refine(
        (value) => value === null || (PAYMENT_METHOD_VALUES as readonly string[]).includes(value),
        "Choose a payment method.",
      )
      .transform((value) => value as (typeof PAYMENT_METHOD_VALUES)[number] | null),
    reference: optionalText(120, "Reference"),
    notes: optionalText(2000, "Notes"),
    clientId: z
      .string()
      .trim()
      .transform((value) => (value === "" ? null : value))
      .refine((value) => value === null || UUID_PATTERN.test(value), "Choose a client."),
    isBillable: z.boolean(),
  })
  .superRefine((values, ctx) => {
    // Object-level checks still run when a field-level one has already failed,
    // so anything that would throw on malformed input has to bail out first —
    // `minorUnitExponent("POUNDS")` throws rather than returning a default.
    if (!CURRENCY_PATTERN.test(values.currency)) return;

    // A currency's minor unit decides how much precision is meaningful. Silently
    // rounding "12.345" to £12.35 would misstate a total the user can see.
    const exponent = minorUnitExponent(values.currency);
    const decimals = AMOUNT_PATTERN.test(values.amount)
      ? (values.amount.split(".")[1]?.length ?? 0)
      : 0;
    if (decimals > exponent) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message:
          exponent === 0
            ? `${values.currency} amounts have no decimal places.`
            : `${values.currency} amounts have at most ${exponent} decimal places.`,
      });
    }

    if (values.taxMode === "rate") {
      const rate = normalizeAmountInput(values.taxRatePercent);
      if (rate === "" || !RATE_PATTERN.test(rate)) {
        ctx.addIssue({
          code: "custom",
          path: ["taxRatePercent"],
          message: "Enter a tax rate, for example 20.",
        });
      } else if (Number(rate) > 100) {
        ctx.addIssue({
          code: "custom",
          path: ["taxRatePercent"],
          message: "A tax rate cannot be above 100%.",
        });
      }
      return;
    }

    const tax = normalizeAmountInput(values.taxAmount);
    if (tax === "" || !AMOUNT_PATTERN.test(tax)) {
      ctx.addIssue({
        code: "custom",
        path: ["taxAmount"],
        message: "Enter the tax amount, for example 25.68.",
      });
      return;
    }
    const taxDecimals = tax.split(".")[1]?.length ?? 0;
    if (taxDecimals > minorUnitExponent(values.currency)) {
      ctx.addIssue({
        code: "custom",
        path: ["taxAmount"],
        message: `${values.currency} amounts have at most ${minorUnitExponent(values.currency)} decimal places.`,
      });
    }
  });

export type ExpenseInput = z.infer<typeof expenseInputSchema>;

/** Builds the tax half of `resolveExpenseAmounts()` from validated input. */
export function taxInputFrom(values: ExpenseInput): ExpenseTaxInput {
  return values.taxMode === "rate"
    ? { mode: "rate", percent: normalizeAmountInput(values.taxRatePercent) }
    : { mode: "amount", amountMajor: normalizeAmountInput(values.taxAmount) };
}

/* -------------------------------------------------------------------------- */
/* Form state                                                                 */
/* -------------------------------------------------------------------------- */

export const EXPENSE_FORM_FIELDS = [
  "vendor",
  "description",
  "expenseDate",
  "category",
  "currency",
  "amount",
  "taxMode",
  "taxRatePercent",
  "taxAmount",
  "paymentMethod",
  "reference",
  "notes",
  "clientId",
  "isBillable",
  "receipt",
] as const;

export type ExpenseFormField = (typeof EXPENSE_FORM_FIELDS)[number];

/** Exactly what the controls hold, so an invalid submit can be re-rendered. */
export interface ExpenseFormValues {
  vendor: string;
  description: string;
  expenseDate: string;
  category: string;
  currency: string;
  amount: string;
  taxMode: ExpenseTaxMode;
  taxRatePercent: string;
  taxAmount: string;
  paymentMethod: string;
  reference: string;
  notes: string;
  clientId: string;
  isBillable: boolean;
}

export interface ExpenseFormState {
  status: "idle" | "error" | "success";
  /** Form-level message: a failure reason, or a confirmation after saving. */
  message?: string;
  fieldErrors?: Partial<Record<ExpenseFormField, string>>;
  /** Echoed back so the form re-renders what was typed, not what was stored. */
  values?: ExpenseFormValues;
}

export const emptyExpenseFormState: ExpenseFormState = { status: "idle" };

/** State for the small confirm-and-go actions (delete expense, delete receipt). */
export interface ExpenseActionState {
  status: "idle" | "error";
  message?: string;
}

export const emptyExpenseActionState: ExpenseActionState = { status: "idle" };

export function blankExpenseValues(overrides: Partial<ExpenseFormValues> = {}): ExpenseFormValues {
  return {
    vendor: "",
    description: "",
    expenseDate: "",
    category: "",
    currency: DEFAULT_EXPENSE_CURRENCY,
    amount: "",
    taxMode: "rate",
    taxRatePercent: DEFAULT_TAX_RATE_PERCENT,
    taxAmount: "",
    paymentMethod: "",
    reference: "",
    notes: "",
    clientId: "",
    isBillable: false,
    ...overrides,
  };
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Reads the submitted controls back out, for validation and for re-rendering. */
export function expenseValuesFromFormData(formData: FormData): ExpenseFormValues {
  const taxMode = field(formData, "taxMode");
  return {
    vendor: field(formData, "vendor"),
    description: field(formData, "description"),
    expenseDate: field(formData, "expenseDate"),
    category: field(formData, "category"),
    currency: field(formData, "currency"),
    amount: field(formData, "amount"),
    taxMode: taxMode === "amount" ? "amount" : "rate",
    taxRatePercent: field(formData, "taxRatePercent"),
    taxAmount: field(formData, "taxAmount"),
    paymentMethod: field(formData, "paymentMethod"),
    reference: field(formData, "reference"),
    notes: field(formData, "notes"),
    clientId: field(formData, "clientId"),
    isBillable: formData.get("isBillable") !== null,
  };
}

/** A stored expense, mapped back onto the editor's controls. */
export function expenseValuesFromRecord(record: {
  vendor: string;
  description: string | null;
  expenseDate: string;
  category: string | null;
  currency: string;
  amount: number;
  taxAmount: number;
  taxRatePercent: string | null;
  paymentMethod: string | null;
  reference: string | null;
  notes: string | null;
  clientId: string | null;
  isBillable: boolean;
}): ExpenseFormValues {
  const usesRate = record.taxRatePercent !== null;
  return {
    vendor: record.vendor,
    description: record.description ?? "",
    expenseDate: record.expenseDate,
    category: record.category ?? "",
    currency: record.currency,
    amount: toMajorString({ amount: record.amount, currency: record.currency }),
    taxMode: usesRate ? "rate" : "amount",
    // Trailing zeros off the numeric column: "20.0000" reads badly in a field.
    taxRatePercent: usesRate ? String(Number(record.taxRatePercent)) : DEFAULT_TAX_RATE_PERCENT,
    taxAmount: toMajorString({ amount: record.taxAmount, currency: record.currency }),
    paymentMethod: record.paymentMethod ?? "",
    reference: record.reference ?? "",
    notes: record.notes ?? "",
    clientId: record.clientId ?? "",
    isBillable: record.isBillable,
  };
}
