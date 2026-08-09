import {
  add,
  decimal,
  fromMajor,
  type DecimalInput,
  type Money,
  MoneyError,
  percentOf,
  subtract,
  sum,
  zero,
} from "./money";

/**
 * Document totals: line maths, discounts, and the per-rate tax breakdown.
 *
 * ## Rounding policy
 *
 * Tax and discount errors have direct legal and financial consequences, so the
 * order of operations is fixed and documented rather than incidental:
 *
 * 1. `gross = quantity × unitPrice`, rounded half-up to minor units.
 * 2. `discount = gross × discountPercent`, rounded half-up.
 * 3. `net = gross − discount` — exact integer subtraction, never re-rounded.
 * 4. Lines are grouped by tax rate. Tax is computed **once per rate group** on
 *    the summed net for that rate, then rounded half-up.
 * 5. `total = netTotal + taxTotal`.
 *
 * Computing tax per rate group rather than per line is what VAT regimes expect,
 * and it keeps per-line rounding error from accumulating into the tax figure.
 * Because steps 3–5 are exact integer arithmetic, the line nets always sum to
 * `netTotal` and the breakdown always sums to `taxTotal` — invariants the tests
 * assert directly.
 */

export interface LineItemInput {
  /** May be fractional (hours, kilograms). */
  quantity: DecimalInput;
  /** Price per unit in **major** units, so sub-cent unit prices stay exact. */
  unitPrice: DecimalInput;
  /** 0–100. Omitted means no discount. */
  discountPercent?: DecimalInput;
  /** 0 or greater, e.g. `20` for 20% VAT. */
  taxRatePercent: DecimalInput;
}

export interface LineTotals {
  gross: Money;
  discount: Money;
  net: Money;
  /** Normalized so "20", "20.0" and 20 group together. */
  taxRatePercent: string;
  tax: Money;
}

export interface TaxBreakdownRow {
  ratePercent: string;
  net: Money;
  tax: Money;
}

export type DepositInput = { percent: DecimalInput } | { amount: DecimalInput };

export interface DocumentTotalsInput {
  currency: string;
  lines: readonly LineItemInput[];
  /** An up-front amount requested against the total. */
  deposit?: DepositInput;
}

export interface DocumentTotals {
  currency: string;
  lines: LineTotals[];
  /** Sum of line gross, before discounts. */
  subtotal: Money;
  discountTotal: Money;
  /** The taxable base. */
  netTotal: Money;
  taxBreakdown: TaxBreakdownRow[];
  taxTotal: Money;
  total: Money;
  /** Requested up-front amount, or null when none was asked for. */
  deposit: Money | null;
  /** `total − deposit`. Equals `total` when there is no deposit. */
  balanceAfterDeposit: Money;
}

/** Collapses equivalent rate spellings to one canonical key. */
function normalizeRate(rate: DecimalInput): string {
  const parsed = decimal(rate);
  if (parsed.isNegative()) {
    throw new MoneyError(`Tax rate cannot be negative, received ${parsed.toString()}.`);
  }
  return parsed.toDecimalPlaces(4).toString();
}

function validateDiscountPercent(discountPercent: DecimalInput): void {
  const parsed = decimal(discountPercent);
  if (parsed.isNegative() || parsed.greaterThan(100)) {
    throw new MoneyError(
      `Discount percent must be between 0 and 100, received ${parsed.toString()}.`,
    );
  }
}

function resolveDeposit(deposit: DepositInput, total: Money): Money {
  if ("percent" in deposit) {
    const parsed = decimal(deposit.percent);
    if (parsed.isNegative() || parsed.greaterThan(100)) {
      throw new MoneyError(
        `Deposit percent must be between 0 and 100, received ${parsed.toString()}.`,
      );
    }
    return percentOf(total, parsed);
  }
  return fromMajor(deposit.amount, total.currency);
}

export function calculateDocumentTotals(input: DocumentTotalsInput): DocumentTotals {
  const { currency, lines: lineInputs } = input;

  // Step 1-3: per-line gross, discount and net.
  const lineBases = lineInputs.map((line) => {
    const gross = fromMajor(decimal(line.quantity).times(decimal(line.unitPrice)), currency);

    let discount = zero(currency);
    if (line.discountPercent !== undefined) {
      validateDiscountPercent(line.discountPercent);
      discount = percentOf(gross, line.discountPercent);
    }

    return {
      gross,
      discount,
      net: subtract(gross, discount),
      taxRatePercent: normalizeRate(line.taxRatePercent),
    };
  });

  // Step 4: group by rate, then tax each group's summed net exactly once.
  const netByRate = new Map<string, Money>();
  for (const line of lineBases) {
    const running = netByRate.get(line.taxRatePercent) ?? zero(currency);
    netByRate.set(line.taxRatePercent, add(running, line.net));
  }

  const taxBreakdown: TaxBreakdownRow[] = [...netByRate.entries()]
    .map(([ratePercent, net]) => ({
      ratePercent,
      net,
      tax: percentOf(net, ratePercent),
    }))
    .sort((a, b) => decimal(a.ratePercent).comparedTo(decimal(b.ratePercent)));

  const taxByRate = new Map(taxBreakdown.map((row) => [row.ratePercent, row.tax]));

  /*
   * Per-line tax is presentational only: it apportions each rate group's rounded
   * tax across that group's lines so the displayed column still sums to the
   * group total. The last line in a group absorbs the rounding remainder.
   */
  const remainderByRate = new Map(taxByRate);
  const lastLineIndexByRate = new Map<string, number>();
  lineBases.forEach((line, index) => lastLineIndexByRate.set(line.taxRatePercent, index));

  const lines: LineTotals[] = lineBases.map((line, index) => {
    const rate = line.taxRatePercent;
    const groupNet = netByRate.get(rate) ?? zero(currency);
    const remaining = remainderByRate.get(rate) ?? zero(currency);

    let tax: Money;
    if (lastLineIndexByRate.get(rate) === index || groupNet.amount === 0) {
      tax = remaining;
    } else {
      const groupTax = taxByRate.get(rate) ?? zero(currency);
      const share = decimal(line.net.amount).dividedBy(groupNet.amount);
      tax = percentOf(groupTax, share.times(100));
    }
    remainderByRate.set(rate, subtract(remaining, tax));

    return { ...line, tax };
  });

  // Step 5: document rollups. All exact integer arithmetic from here.
  const subtotal = sum(
    lineBases.map((line) => line.gross),
    currency,
  );
  const discountTotal = sum(
    lineBases.map((line) => line.discount),
    currency,
  );
  const netTotal = sum(
    lineBases.map((line) => line.net),
    currency,
  );
  const taxTotal = sum(
    taxBreakdown.map((row) => row.tax),
    currency,
  );
  const total = add(netTotal, taxTotal);

  const deposit = input.deposit ? resolveDeposit(input.deposit, total) : null;

  return {
    currency,
    lines,
    subtotal,
    discountTotal,
    netTotal,
    taxBreakdown,
    taxTotal,
    total,
    deposit,
    balanceAfterDeposit: deposit ? subtract(total, deposit) : total,
  };
}
