import { Decimal } from "decimal.js";

import { assertCurrencyCode, minorUnitExponent } from "./currency";

/**
 * Exact monetary arithmetic.
 *
 * Amounts are integer **minor units** (cents, fils, yen) tagged with a currency.
 * Intermediate arithmetic runs through decimal.js at high precision and is
 * rounded back to minor units only at explicit, documented points — never by
 * accident, and never through IEEE-754 float math.
 *
 * Minor units are `number`, not `bigint`, on purpose: bigint cannot cross the
 * React Server Component boundary without a custom serializer. `number` holds
 * every integer up to 2^53, which is ~90 trillion in minor units — far beyond
 * any invoice this system will issue. `money()` enforces that ceiling.
 */

/** Commercial rounding: half away from zero, matching invoice conventions. */
const Dec = Decimal.clone({
  precision: 34,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -30,
  toExpPos: 30,
});

export type DecimalInput = string | number | Decimal;

export interface Money {
  /** Integer minor units. Negative is allowed (credit notes, refunds). */
  readonly amount: number;
  /** ISO 4217 code. */
  readonly currency: string;
}

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

/** Parses any accepted numeric input into a high-precision decimal. */
export function decimal(value: DecimalInput): Decimal {
  const parsed = value instanceof Decimal ? new Dec(value.toString()) : new Dec(value);
  if (!parsed.isFinite()) {
    throw new MoneyError(`"${String(value)}" is not a finite number.`);
  }
  return parsed;
}

/** Builds a Money from integer minor units. */
export function money(minorUnits: number, currency: string): Money {
  assertCurrencyCode(currency);
  if (!Number.isInteger(minorUnits)) {
    throw new MoneyError(
      `Minor units must be a whole number, received ${minorUnits}. Use fromMajor() for decimal amounts.`,
    );
  }
  if (!Number.isSafeInteger(minorUnits)) {
    throw new MoneyError(`Amount ${minorUnits} exceeds the safe integer range.`);
  }
  return { amount: minorUnits, currency };
}

export function zero(currency: string): Money {
  return money(0, currency);
}

/**
 * Converts a major-unit amount ("12.345") to Money, rounding half-up to the
 * currency's minor unit. This is the single place decimals become integers.
 */
export function fromMajor(value: DecimalInput, currency: string): Money {
  const exponent = minorUnitExponent(currency);
  const minorUnits = decimal(value)
    .times(new Dec(10).pow(exponent))
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return money(minorUnits.toNumber(), currency);
}

/** Exact major-unit value, for further arithmetic. */
export function toMajorDecimal(value: Money): Decimal {
  return new Dec(value.amount).dividedBy(new Dec(10).pow(minorUnitExponent(value.currency)));
}

/** Exact major-unit string, e.g. "1234.50". Use for PDFs, exports, and tests. */
export function toMajorString(value: Money): string {
  return toMajorDecimal(value).toFixed(minorUnitExponent(value.currency));
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new MoneyError(`Cannot combine ${a.currency} with ${b.currency}.`);
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amount + b.amount, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amount - b.amount, a.currency);
}

export function negate(value: Money): Money {
  return money(-value.amount, value.currency);
}

/** Sums a list. `currency` is required so an empty list still has a currency. */
export function sum(values: readonly Money[], currency: string): Money {
  return values.reduce((total, value) => add(total, value), zero(currency));
}

/** Multiplies by a scalar and rounds half-up back to minor units. */
export function multiply(value: Money, factor: DecimalInput): Money {
  const scaled = new Dec(value.amount)
    .times(decimal(factor))
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return money(scaled.toNumber(), value.currency);
}

/** `percent` is expressed as a percentage: 20 means 20%. */
export function percentOf(value: Money, percent: DecimalInput): Money {
  return multiply(value, decimal(percent).dividedBy(100));
}

export function isZero(value: Money): boolean {
  return value.amount === 0;
}

export function isNegative(value: Money): boolean {
  return value.amount < 0;
}

/** Returns -1, 0 or 1. */
export function compare(a: Money, b: Money): number {
  assertSameCurrency(a, b);
  return Math.sign(a.amount - b.amount);
}

export function equals(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.amount === b.amount;
}

/** Locale-aware display string, e.g. "£1,234.50". */
export function format(value: Money, locale = "en-GB"): string {
  const exponent = minorUnitExponent(value.currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: value.currency,
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  }).format(toMajorDecimal(value).toNumber());
}
