/**
 * Client validation and form plumbing.
 *
 * Deliberately **pure**: no database, no `server-only`, no `next/*`. The create
 * and edit forms are client components and need the same field list, the same
 * currency options and the same shape of form values that the Server Actions
 * validate against, so this module has to be importable from both sides of the
 * boundary. Everything that touches Postgres lives in `./queries.ts` and
 * `./actions.ts`.
 *
 * Requirements: §4.6 — "Each client record should store a company name, a
 * contact person, and contact details such as email, phone, and billing
 * address, along with tax identifiers where relevant."
 */

import { z } from "zod";

import type { Client } from "@/db/schema";

/* -------------------------------------------------------------------------- */
/* Field list                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Every editable field, in the order the form renders them. Used to build the
 * form value record, the CSV column mapping, and the field-error map — keeping
 * one list means a new field cannot be half-wired.
 */
export const CLIENT_FIELD_KEYS = [
  "companyName",
  "contactPerson",
  "email",
  "phone",
  "website",
  "billingAddressLine1",
  "billingAddressLine2",
  "billingCity",
  "billingRegion",
  "billingPostalCode",
  "billingCountry",
  "taxNumber",
  "registrationNumber",
  "currency",
  "defaultPaymentTermsDays",
  "notes",
] as const;

export type ClientFieldKey = (typeof CLIENT_FIELD_KEYS)[number];

/** Human labels, shared by the form, the CSV mapper and the error report. */
export const CLIENT_FIELD_LABELS: Record<ClientFieldKey, string> = {
  companyName: "Company name",
  contactPerson: "Contact person",
  email: "Email",
  phone: "Phone",
  website: "Website",
  billingAddressLine1: "Address line 1",
  billingAddressLine2: "Address line 2",
  billingCity: "City",
  billingRegion: "Region or county",
  billingPostalCode: "Postcode",
  billingCountry: "Country",
  taxNumber: "VAT / tax number",
  registrationNumber: "Company registration number",
  currency: "Default currency",
  defaultPaymentTermsDays: "Payment terms (days)",
  notes: "Notes",
};

/* -------------------------------------------------------------------------- */
/* Currencies                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The currencies offered in the picker. Any syntactically valid ISO 4217 code
 * is *accepted* (a CSV import may legitimately carry one that is not listed) —
 * this list only decides what the dropdown shows.
 */
export const CURRENCY_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "GBP", label: "GBP — Pound sterling" },
  { value: "EUR", label: "EUR — Euro" },
  { value: "USD", label: "USD — US dollar" },
  { value: "CHF", label: "CHF — Swiss franc" },
  { value: "SEK", label: "SEK — Swedish krona" },
  { value: "NOK", label: "NOK — Norwegian krone" },
  { value: "DKK", label: "DKK — Danish krone" },
  { value: "PLN", label: "PLN — Polish złoty" },
  { value: "CZK", label: "CZK — Czech koruna" },
  { value: "CAD", label: "CAD — Canadian dollar" },
  { value: "AUD", label: "AUD — Australian dollar" },
  { value: "NZD", label: "NZD — New Zealand dollar" },
  { value: "SGD", label: "SGD — Singapore dollar" },
  { value: "AED", label: "AED — UAE dirham" },
  { value: "INR", label: "INR — Indian rupee" },
  { value: "JPY", label: "JPY — Japanese yen" },
  { value: "ZAR", label: "ZAR — South African rand" },
];

export const DEFAULT_CLIENT_CURRENCY = "GBP";

/* -------------------------------------------------------------------------- */
/* Zod schema                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Trim, then treat an empty string as "not supplied".
 *
 * A cleared form field arrives as `""`, and a CSV cell is very often `""` or
 * `" "`. Both mean the same thing as the field being absent, and storing an
 * empty string would make `email is null` checks lie.
 */
function blankToUndefined(value: unknown): unknown {
  if (value === null) return undefined;
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function optionalText(max: number, label: string) {
  return z.preprocess(
    blankToUndefined,
    z.string().max(max, `${label} cannot be longer than ${max} characters.`).optional(),
  );
}

const currencySchema = z.preprocess(
  (value) => {
    const normalised = blankToUndefined(value);
    return typeof normalised === "string" ? normalised.toUpperCase() : normalised;
  },
  z
    .string()
    .regex(/^[A-Z]{3}$/, "Use a three-letter ISO currency code, for example GBP.")
    .optional(),
);

const countrySchema = z.preprocess(
  (value) => {
    const normalised = blankToUndefined(value);
    return typeof normalised === "string" ? normalised.toUpperCase() : normalised;
  },
  z
    .string()
    .regex(/^[A-Z]{2}$/, "Use a two-letter ISO country code, for example GB.")
    .optional(),
);

/**
 * The validated client record.
 *
 * `companyName` is the only required field: §4.6 asks for a directory keyed by
 * company, and demanding an email up front would block the bulk import of a
 * historical client list where some rows have nothing but a name.
 */
export const clientInputSchema = z.object({
  companyName: z.preprocess(
    blankToUndefined,
    z
      .string("Enter the company name.")
      .min(1, "Enter the company name.")
      .max(200, "Company name cannot be longer than 200 characters."),
  ),
  contactPerson: optionalText(160, "Contact person"),
  email: z.preprocess(
    blankToUndefined,
    z.email("Enter a valid email address.").max(254).optional(),
  ),
  phone: optionalText(60, "Phone"),
  website: optionalText(255, "Website"),
  billingAddressLine1: optionalText(200, "Address line 1"),
  billingAddressLine2: optionalText(200, "Address line 2"),
  billingCity: optionalText(120, "City"),
  billingRegion: optionalText(120, "Region"),
  billingPostalCode: optionalText(32, "Postcode"),
  billingCountry: countrySchema,
  taxNumber: optionalText(64, "VAT / tax number"),
  registrationNumber: optionalText(64, "Registration number"),
  currency: currencySchema,
  defaultPaymentTermsDays: z.preprocess(
    blankToUndefined,
    z.coerce
      .number("Payment terms must be a whole number of days.")
      .int("Payment terms must be a whole number of days.")
      .min(0, "Payment terms cannot be negative.")
      .max(365, "Payment terms cannot exceed 365 days.")
      .optional(),
  ),
  notes: optionalText(4000, "Notes"),
});

export type ClientInput = z.infer<typeof clientInputSchema>;

/** A client id, as it arrives from a form or a client-side action call. */
export const clientIdSchema = z.uuid("That client could not be found.");

/* -------------------------------------------------------------------------- */
/* Form values                                                                */
/* -------------------------------------------------------------------------- */

/** Raw string values, the shape a form round-trips. */
export type ClientFormValues = Record<ClientFieldKey, string>;

export function emptyClientFormValues(): ClientFormValues {
  const values = {} as ClientFormValues;
  for (const key of CLIENT_FIELD_KEYS) values[key] = "";
  values.currency = DEFAULT_CLIENT_CURRENCY;
  return values;
}

/** Pulls the form fields out of a `FormData`, ignoring anything else on it. */
export function clientFormValuesFromFormData(formData: FormData): ClientFormValues {
  const values = {} as ClientFormValues;
  for (const key of CLIENT_FIELD_KEYS) {
    const raw = formData.get(key);
    values[key] = typeof raw === "string" ? raw : "";
  }
  return values;
}

/** Fills the edit form from a stored row — nulls become empty strings. */
export function clientFormValuesFromClient(client: Client): ClientFormValues {
  return {
    companyName: client.companyName,
    contactPerson: client.contactPerson ?? "",
    email: client.email ?? "",
    phone: client.phone ?? "",
    website: client.website ?? "",
    billingAddressLine1: client.billingAddressLine1 ?? "",
    billingAddressLine2: client.billingAddressLine2 ?? "",
    billingCity: client.billingCity ?? "",
    billingRegion: client.billingRegion ?? "",
    billingPostalCode: client.billingPostalCode ?? "",
    billingCountry: client.billingCountry ?? "",
    taxNumber: client.taxNumber ?? "",
    registrationNumber: client.registrationNumber ?? "",
    currency: client.currency,
    defaultPaymentTermsDays:
      client.defaultPaymentTermsDays === null ? "" : String(client.defaultPaymentTermsDays),
    notes: client.notes ?? "",
  };
}

/* -------------------------------------------------------------------------- */
/* Action state                                                               */
/* -------------------------------------------------------------------------- */

export type ClientFieldErrors = Partial<Record<ClientFieldKey, string>>;

export interface ClientFormState {
  status: "idle" | "error";
  /** Form-level failure, shown above the fields. */
  message?: string;
  fieldErrors?: ClientFieldErrors;
  /** Echoed back so a failed submit does not wipe what was typed. */
  values?: ClientFormValues;
}

export const emptyClientFormState: ClientFormState = { status: "idle" };

/**
 * Turns a `ZodError` from `clientInputSchema` into one message per field.
 *
 * Only the first message per field survives — a control has room for one line,
 * and showing "required" and "too long" together helps nobody.
 */
export function clientFieldErrors(error: z.ZodError): ClientFieldErrors {
  const { fieldErrors } = z.flattenError(error);
  const result: ClientFieldErrors = {};

  for (const key of CLIENT_FIELD_KEYS) {
    const messages = (fieldErrors as Record<string, string[] | undefined>)[key];
    const first = messages?.[0];
    if (first) result[key] = first;
  }

  return result;
}

/** Every validation message, flattened for the CSV import report. */
export function clientErrorMessages(error: z.ZodError): string[] {
  const errors = clientFieldErrors(error);
  return CLIENT_FIELD_KEYS.filter((key) => errors[key]).map(
    (key) => `${CLIENT_FIELD_LABELS[key]}: ${errors[key]}`,
  );
}

/* -------------------------------------------------------------------------- */
/* Persistence shape                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Database column values for a validated input.
 *
 * Every optional field is written as an explicit `null` rather than left
 * `undefined`, because drizzle *skips* undefined keys on `update` — clearing a
 * phone number in the edit form would silently keep the old one.
 */
export function clientColumnValues(input: ClientInput) {
  return {
    companyName: input.companyName,
    contactPerson: input.contactPerson ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    website: input.website ?? null,
    billingAddressLine1: input.billingAddressLine1 ?? null,
    billingAddressLine2: input.billingAddressLine2 ?? null,
    billingCity: input.billingCity ?? null,
    billingRegion: input.billingRegion ?? null,
    billingPostalCode: input.billingPostalCode ?? null,
    billingCountry: input.billingCountry ?? null,
    taxNumber: input.taxNumber ?? null,
    registrationNumber: input.registrationNumber ?? null,
    currency: input.currency ?? DEFAULT_CLIENT_CURRENCY,
    defaultPaymentTermsDays: input.defaultPaymentTermsDays ?? null,
    notes: input.notes ?? null,
  };
}
