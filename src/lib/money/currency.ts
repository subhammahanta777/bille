/**
 * ISO 4217 currency metadata.
 *
 * Money is stored and computed in *minor units* (integers), so every currency
 * needs to declare how many decimal places its minor unit has. Most are 2, but
 * getting JPY or KWD wrong silently misstates totals by a factor of 100 or 10.
 */

const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

export const DEFAULT_MINOR_UNIT_EXPONENT = 2;

/** Currencies whose minor-unit exponent is not the default of 2. */
const MINOR_UNIT_EXPONENT_OVERRIDES: Readonly<Record<string, number>> = {
  // Zero-decimal currencies: the minor unit is the major unit.
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  UYI: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  // Three-decimal currencies.
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  // Four-decimal.
  CLF: 4,
};

export class CurrencyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CurrencyError";
  }
}

export function assertCurrencyCode(currency: string): void {
  if (!CURRENCY_CODE_PATTERN.test(currency)) {
    throw new CurrencyError(
      `"${currency}" is not a valid ISO 4217 code (expected three uppercase letters).`,
    );
  }
}

/** Number of decimal places in this currency's minor unit. */
export function minorUnitExponent(currency: string): number {
  assertCurrencyCode(currency);
  return MINOR_UNIT_EXPONENT_OVERRIDES[currency] ?? DEFAULT_MINOR_UNIT_EXPONENT;
}
