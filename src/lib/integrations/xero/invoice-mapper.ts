/**
 * Finvoyce invoice -> Xero `Invoice`.
 *
 * Pure: takes the already-resolved Xero contact id and tax-type lookup and
 * returns a plain object, so it is testable without a network call.
 *
 * ponytail: tax is mapped by matching each line's rate percentage against the
 * org's configured Xero tax rates (`resolveTaxType` in `sync.ts`); a rate with
 * no match falls back to `"NONE"` with the exact tax amount sent as an
 * override, so the invoice total is always right even when the percentage
 * label does not exist in the destination org. Upgrade path: let the owner
 * map Finvoyce rates to Xero tax types explicitly once there is a settings screen
 * for it.
 */

import { CurrencyCode, Invoice, LineAmountTypes, type LineItem } from "xero-node";

import type { DocumentLineJson, DocumentDetailJson } from "@/lib/api/resources/documents";
import { fromMajor } from "@/lib/money/money";

export type TaxTypeResolver = (ratePercent: string) => string | undefined;

/**
 * `line.tax` is a real Money value (its `minorUnits` is the exact integer the
 * app stores). The Xero SDK's TypeScript types only accept `number`, so this
 * is an unavoidable boundary conversion — but we re-parse the JS number back
 * through the money engine and check it lands on the same minor units before
 * trusting it, so a float-precision loss fails loudly instead of quietly
 * sending Xero a wrong tax amount.
 */
function taxAmountForXero(tax: DocumentLineJson["tax"]): number {
  const asNumber = Number(tax.amount);
  if (fromMajor(asNumber, tax.currency).amount !== tax.minorUnits) {
    throw new Error(
      `Xero export: "${tax.amount}" ${tax.currency} lost precision converting to a JS number (expected ${tax.minorUnits} minor units).`,
    );
  }
  return asNumber;
}

function mapLine(line: DocumentLineJson, resolveTaxType: TaxTypeResolver): LineItem {
  const taxType = resolveTaxType(line.taxRatePercent);
  const item: LineItem = {
    description: line.description,
    quantity: Number(line.quantity),
    unitAmount: Number(line.unitPrice),
    discountRate: Number(line.discountPercent || "0"),
    taxAmount: taxAmountForXero(line.tax),
  };
  if (taxType) item.taxType = taxType;
  return item;
}

export function mapDocumentToXeroInvoice(
  document: DocumentDetailJson,
  xeroContactId: string,
  resolveTaxType: TaxTypeResolver,
): Invoice {
  const currencyCode = CurrencyCode[document.currency as keyof typeof CurrencyCode];

  return {
    type: Invoice.TypeEnum.ACCREC,
    contact: { contactID: xeroContactId },
    lineItems: document.lines.map((line) => mapLine(line, resolveTaxType)),
    date: document.issueDate,
    dueDate: document.dueDate ?? undefined,
    reference: document.reference ?? document.number ?? undefined,
    invoiceNumber: document.number ?? undefined,
    ...(currencyCode ? { currencyCode } : {}),
    lineAmountTypes: LineAmountTypes.Exclusive,
    status: document.status === "draft" ? Invoice.StatusEnum.DRAFT : Invoice.StatusEnum.AUTHORISED,
  };
}
