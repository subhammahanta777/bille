/**
 * `Money` (minor units + currency) as JSON: `{ amount: "1234.50", minorUnits:
 * 123450, currency: "GBP" }`. `amount` is the major-unit decimal string an
 * external system will want to display or re-parse; `minorUnits` is the exact
 * integer this app stores, offered so a careful caller never has to re-derive
 * it by dividing a float. Never a JS `number` for the decimal amount — that is
 * the one thing the money engine exists to prevent (see `src/lib/money/money.ts`).
 */

import { toMajorString, type Money } from "@/lib/money/money";

export interface MoneyJson {
  amount: string;
  minorUnits: number;
  currency: string;
}

export function moneyJson(value: Money): MoneyJson {
  return { amount: toMajorString(value), minorUnits: value.amount, currency: value.currency };
}
