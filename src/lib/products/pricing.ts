/**
 * The major ↔ minor unit boundary for the product catalogue.
 *
 * A catalogue price is typed by a human in **major** units ("120.00") and
 * persisted in `products.default_unit_price` as **integer minor units**
 * (`12000`), exactly as `src/db/schema.ts` documents. This module is the single
 * place that conversion happens, and it is deliberately pure — no database, no
 * `server-only` — so the Server Action, the form and the unit tests all agree on
 * one implementation.
 *
 * Policy decisions worth knowing, all of them tested in `./pricing.test.ts`:
 *
 *  - **No silent rounding.** `fromMajor()` would happily round "12.005" to
 *    £12.01, but a price list is authored, not calculated: quietly changing what
 *    the user typed is how a catalogue drifts away from the quote that was
 *    given. Anything with more decimal places than the currency's minor unit is
 *    rejected with the currency named in the message. (Sub-cent *line* prices
 *    are still possible — `document_line_items.unit_price` is `numeric(18,6)` in
 *    major units for exactly that case — they just are not catalogue defaults.)
 *  - **A comma is an error, not a guess.** "1,5" is £1.50 in Berlin and £15 in
 *    London. Rather than pick, the parser refuses and says what it wants.
 *  - **Blank means zero**, so a service quoted on application can live in the
 *    catalogue without an invented price.
 *  - Currency awareness throughout: JPY has no minor unit and KWD has three, so
 *    the accepted precision is derived from the currency, never hard-coded to 2.
 */

import { minorUnitExponent } from "@/lib/money/currency";
import { decimal, fromMajor, money, toMajorString, type Money } from "@/lib/money/money";

/**
 * Characters removed before parsing: every flavour of space, the digit-grouping
 * marks used outside the comma/full-stop pair, and the currency symbols someone
 * pasting from a price list is likely to bring with them.
 */
const STRIP_PATTERN = /[\s  _'’£$€¥₹]/g;

/** Digits with an optional single full stop. Signs and exponents are not prices. */
const DECIMAL_PATTERN = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

/** Tax rates are `numeric(9, 4)` in the schema — four decimal places, no more. */
export const MAX_RATE_DECIMAL_PLACES = 4;

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

/** Strips grouping marks and currency symbols. Exported for the rate parser. */
export function normaliseNumericInput(input: string): string {
  return (input ?? "").replace(STRIP_PATTERN, "");
}

/** Count of digits after the full stop in an already-validated decimal string. */
function decimalPlaces(value: string): number {
  const dot = value.indexOf(".");
  return dot === -1 ? 0 : value.length - dot - 1;
}

/** Turns "12." into "12" and ".5" into "0.5" so decimal.js will accept it. */
function tidy(value: string): string {
  let out = value;
  if (out.endsWith(".")) out = out.slice(0, -1);
  if (out.startsWith(".")) out = `0${out}`;
  return out;
}

/**
 * Parses a human-entered major-unit price into `Money` (integer minor units).
 *
 * Returns a result object rather than throwing: every caller is validating a
 * form field and wants the message, not a stack trace.
 */
export function parsePriceMajor(input: string, currency: string): ParseResult<Money> {
  let exponent: number;
  try {
    exponent = minorUnitExponent(currency);
  } catch {
    return { ok: false, error: "Choose a currency before setting a price." };
  }

  const cleaned = normaliseNumericInput(input);

  // A catalogue entry may legitimately have no default price.
  if (cleaned === "") return { ok: true, value: money(0, currency) };

  if (cleaned.includes(",")) {
    return {
      ok: false,
      error: "Use a full stop for the decimal point, for example 120.00.",
    };
  }

  if (cleaned.startsWith("-")) {
    return { ok: false, error: "A catalogue price cannot be negative." };
  }

  if (!DECIMAL_PATTERN.test(cleaned)) {
    return { ok: false, error: "Enter the price in digits, for example 120.00." };
  }

  const places = decimalPlaces(cleaned);
  if (places > exponent) {
    return {
      ok: false,
      error:
        exponent === 0
          ? `${currency} prices have no decimal places.`
          : `${currency} prices have at most ${exponent} decimal place${
              exponent === 1 ? "" : "s"
            }.`,
    };
  }

  try {
    return { ok: true, value: fromMajor(tidy(cleaned), currency) };
  } catch {
    // `money()` refuses anything past the safe-integer ceiling.
    return { ok: false, error: "That price is larger than this system can store." };
  }
}

/**
 * The inverse: minor units back to the exact major-unit string a form input
 * should show. Always the currency's full precision ("12.00", not "12"), so the
 * field round-trips through `parsePriceMajor` unchanged.
 */
export function formatPriceForInput(minorUnits: number, currency: string): string {
  return toMajorString(money(minorUnits, currency));
}

/**
 * Parses a tax rate percentage ("20", "5.5", "") into its canonical string.
 *
 * Canonical means "the shortest spelling of the same number": "20.0000", "20.0"
 * and "20" all become "20", which is what `calculateDocumentTotals` groups tax
 * rates by. Stored straight into `products.default_tax_rate_percent`.
 */
export function parseRatePercent(input: string): ParseResult<string> {
  const cleaned = normaliseNumericInput(input);

  if (cleaned === "") return { ok: true, value: "0" };

  if (cleaned.includes(",")) {
    return { ok: false, error: "Use a full stop for the decimal point, for example 5.5." };
  }

  if (cleaned.startsWith("-")) {
    return { ok: false, error: "A tax rate cannot be negative." };
  }

  if (!DECIMAL_PATTERN.test(cleaned)) {
    return { ok: false, error: "Enter the tax rate as a percentage, for example 20." };
  }

  if (decimalPlaces(cleaned) > MAX_RATE_DECIMAL_PLACES) {
    return {
      ok: false,
      error: `A tax rate can have at most ${MAX_RATE_DECIMAL_PLACES} decimal places.`,
    };
  }

  const parsed = decimal(tidy(cleaned));
  if (parsed.greaterThan(100)) {
    return { ok: false, error: "A tax rate cannot be more than 100%." };
  }

  return { ok: true, value: parsed.toString() };
}

/**
 * Display form of a rate read back from Postgres. `numeric(9, 4)` comes back as
 * "20.0000"; nobody wants to read that in a table cell.
 */
/**
 * The symbol a currency displays with — "£", "€", "¥" — for the price field's
 * leading adornment. Falls back to the ISO code, which is never wrong, only
 * longer. Never used for formatting an amount: that is `MoneyText`'s job, and it
 * goes through the money engine's `format()`.
 */
export function currencySymbol(currency: string, locale = "en-GB"): string {
  const code = (currency ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return "";

  try {
    const parts = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);

    return parts.find((part) => part.type === "currency")?.value ?? code;
  } catch {
    return code;
  }
}

export function formatRatePercent(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "0";
  try {
    return decimal(value).toString();
  } catch {
    return value;
  }
}
