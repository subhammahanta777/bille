/**
 * The catalogue's validation contract and form state shape.
 *
 * Kept free of `server-only`, `next/*` and the database on purpose: a
 * `"use server"` module may only export async functions, so the client form
 * cannot import its state type from `./actions.ts`. Everything both sides need
 * to agree on lives here, and the only runtime dependencies are zod and the
 * pure parsers in `./pricing.ts`.
 *
 * Terminology note. The schema column is `products.is_archived`; the product
 * surface talks about an **active** flag, because "archive" is a filing verb and
 * the thing the user is deciding is whether this item still shows up in the
 * invoice line-item picker. `isActive === !isArchived`, and the mapping happens
 * exactly twice — once in `./queries.ts` on the way out, once in `./actions.ts`
 * on the way in.
 */

import { z } from "zod";

import { parsePriceMajor, parseRatePercent } from "./pricing";

/* -------------------------------------------------------------------------- */
/* Vocabulary                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Units offered as suggestions. `products.default_unit` is free text — the list
 * is a `<datalist>`, not a closed enum, because "per API call" is a real unit
 * and no fixed list survives contact with a real price book.
 */
export const COMMON_UNITS: readonly string[] = [
  "item",
  "hour",
  "half day",
  "day",
  "week",
  "month",
  "year",
  "word",
  "page",
  "licence",
  "user",
  "km",
  "mile",
  "kg",
  "g",
  "litre",
  "m²",
];

/**
 * Currencies offered in the picker. `currency` is a plain ISO 4217 code column,
 * so anything valid can be stored; the form widens this list at render time with
 * whatever the record and the account default actually use.
 */
export const COMMON_CURRENCIES: readonly string[] = [
  "GBP",
  "EUR",
  "USD",
  "CAD",
  "AUD",
  "NZD",
  "CHF",
  "SEK",
  "NOK",
  "DKK",
  "PLN",
  "CZK",
  "JPY",
  "INR",
  "SGD",
  "HKD",
  "AED",
  "ZAR",
];

/**
 * The shortlist plus whatever the account and the existing catalogue actually
 * use, de-duplicated and sorted — so a currency configured in settings, or one
 * already on a record, is always selectable even when it is outside the
 * shortlist. Anything that is not a three-letter code is dropped.
 */
export function mergeCurrencyOptions(
  ...extra: readonly (string | null | undefined | readonly string[])[]
): string[] {
  const merged = new Set<string>(COMMON_CURRENCIES);

  for (const value of extra) {
    if (value === null || value === undefined) continue;
    for (const code of typeof value === "string" ? [value] : value) {
      const normalised = code.trim().toUpperCase();
      if (/^[A-Z]{3}$/.test(normalised)) merged.add(normalised);
    }
  }

  return [...merged].sort();
}

/** List-view filter over the active flag. */
export const PRODUCT_STATUS_FILTERS = ["active", "inactive", "all"] as const;
export type ProductStatusFilter = (typeof PRODUCT_STATUS_FILTERS)[number];

export const DEFAULT_STATUS_FILTER: ProductStatusFilter = "active";

/** Narrows an untrusted `?status=` query parameter. */
export function parseStatusFilter(value: unknown): ProductStatusFilter {
  return PRODUCT_STATUS_FILTERS.includes(value as ProductStatusFilter)
    ? (value as ProductStatusFilter)
    : DEFAULT_STATUS_FILTER;
}

/** Rows per page in the list view. */
export const PRODUCTS_PAGE_SIZE = 25;

/** Narrows an untrusted `?page=` query parameter to a 1-based page number. */
export function parsePageParam(value: unknown): number {
  const page = Number.parseInt(typeof value === "string" ? value : "", 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

/* -------------------------------------------------------------------------- */
/* Field limits                                                               */
/* -------------------------------------------------------------------------- */

export const NAME_MAX = 200;
export const DESCRIPTION_MAX = 2000;
export const SKU_MAX = 64;
export const UNIT_MAX = 32;
/** Longest search term accepted, so a pathological `ILIKE` cannot be posted. */
export const SEARCH_MAX = 120;

/* -------------------------------------------------------------------------- */
/* The input schema                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Validated catalogue input.
 *
 * The price and the tax rate are validated in the object-level transform rather
 * than field-by-field, because both depend on the submitted `currency`: how many
 * decimal places "12.345" may have is a fact about JPY vs GBP vs KWD, not about
 * the string. The transform emits `defaultUnitPriceMinor` so the caller never
 * touches the conversion itself.
 */
export const productInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Give this item a name.")
      .max(NAME_MAX, `Keep the name under ${NAME_MAX} characters.`),
    description: z
      .string()
      .trim()
      .max(DESCRIPTION_MAX, `Keep the description under ${DESCRIPTION_MAX} characters.`)
      .transform((value) => (value === "" ? null : value)),
    sku: z
      .string()
      .trim()
      .max(SKU_MAX, `Keep the code under ${SKU_MAX} characters.`)
      .transform((value) => (value === "" ? null : value)),
    defaultUnit: z
      .string()
      .trim()
      .min(1, "Give this item a unit, for example “hour” or “item”.")
      .max(UNIT_MAX, `Keep the unit under ${UNIT_MAX} characters.`),
    currency: z
      .string()
      .transform((value) => value.trim().toUpperCase())
      .refine(
        (value) => /^[A-Z]{3}$/.test(value),
        "Choose a currency (a three-letter ISO code such as GBP).",
      ),
    defaultUnitPrice: z.string(),
    defaultTaxRatePercent: z.string(),
    isActive: z.boolean(),
  })
  .transform((values, ctx) => {
    const price = parsePriceMajor(values.defaultUnitPrice, values.currency);
    if (!price.ok) {
      ctx.addIssue({ code: "custom", path: ["defaultUnitPrice"], message: price.error });
    }

    const rate = parseRatePercent(values.defaultTaxRatePercent);
    if (!rate.ok) {
      ctx.addIssue({
        code: "custom",
        path: ["defaultTaxRatePercent"],
        message: rate.error,
      });
    }

    if (!price.ok || !rate.ok) return z.NEVER;

    return {
      name: values.name,
      description: values.description,
      sku: values.sku,
      defaultUnit: values.defaultUnit,
      currency: values.currency,
      /** Integer minor units, ready for the `bigint` column. */
      defaultUnitPriceMinor: price.value.amount,
      /** Canonical rate string, ready for the `numeric(9, 4)` column. */
      defaultTaxRatePercent: rate.value,
      isActive: values.isActive,
    };
  });

export type ProductInput = z.infer<typeof productInputSchema>;

/* -------------------------------------------------------------------------- */
/* Form state                                                                 */
/* -------------------------------------------------------------------------- */

export const PRODUCT_FORM_FIELDS = [
  "name",
  "description",
  "sku",
  "defaultUnit",
  "currency",
  "defaultUnitPrice",
  "defaultTaxRatePercent",
  "isActive",
] as const;

export type ProductFormField = (typeof PRODUCT_FORM_FIELDS)[number];

/** Exactly what the `<form>` holds — every value a string except the checkbox. */
export interface ProductFormValues {
  name: string;
  description: string;
  sku: string;
  defaultUnit: string;
  currency: string;
  /** Major units, as typed. */
  defaultUnitPrice: string;
  defaultTaxRatePercent: string;
  isActive: boolean;
}

export interface ProductFormState {
  status: "idle" | "error";
  /** Form-level failure shown above the fields. */
  message?: string;
  fieldErrors?: Partial<Record<ProductFormField, string>>;
  /** Echoed back so a rejected submit never discards what was typed. */
  values: ProductFormValues;
}

export function emptyProductFormValues(
  overrides: Partial<ProductFormValues> = {},
): ProductFormValues {
  return {
    name: "",
    description: "",
    sku: "",
    defaultUnit: "item",
    currency: "GBP",
    defaultUnitPrice: "",
    defaultTaxRatePercent: "20",
    isActive: true,
    ...overrides,
  };
}

export function idleProductFormState(values: ProductFormValues): ProductFormState {
  return { status: "idle", values };
}

/** Pulls the form values back out of a `FormData` payload, untrusted and raw. */
export function readProductFormValues(formData: FormData): ProductFormValues {
  const text = (key: ProductFormField): string => {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
  };

  return {
    name: text("name"),
    description: text("description"),
    sku: text("sku"),
    defaultUnit: text("defaultUnit"),
    currency: text("currency"),
    defaultUnitPrice: text("defaultUnitPrice"),
    defaultTaxRatePercent: text("defaultTaxRatePercent"),
    // An unchecked checkbox is simply absent from the payload.
    isActive: formData.get("isActive") !== null,
  };
}
