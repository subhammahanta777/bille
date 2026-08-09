import type { Metadata } from "next";

import { PageHeader, TextLink } from "@/components/ui";
import { requirePermission } from "@/lib/auth/rbac";
import { getCatalogueDefaults, listCatalogueCurrencies } from "@/lib/products/queries";
import { emptyProductFormValues, mergeCurrencyOptions } from "@/lib/products/schema";

import { ProductForm } from "../product-form";

export const metadata: Metadata = {
  title: "New catalogue item",
};

/**
 * Create one catalogue entry.
 *
 * The page is gated as well as the action: `requirePermission` here means an
 * accountant following a stale link gets the authorisation error rather than a
 * form that will refuse them after they have filled it in. `saveProductAction`
 * still runs the same guard — this is the courtesy, that is the control.
 */
export default async function NewProductPage() {
  await requirePermission("manage_products");

  const [defaults, used] = await Promise.all([
    getCatalogueDefaults(),
    listCatalogueCurrencies(),
  ]);

  return (
    <>
      <PageHeader
        eyebrow={<TextLink href="/products">← Products and services</TextLink>}
        title="New catalogue item"
        subtitle="Name it once, then add it to any document as a line item."
      />

      <ProductForm
        initialValues={emptyProductFormValues({
          currency: defaults.currency,
          defaultTaxRatePercent: defaults.taxRatePercent,
        })}
        currencyOptions={mergeCurrencyOptions(defaults.currency, used)}
        taxRateOptions={defaults.taxRateOptions}
        submitLabel="Create item"
      />
    </>
  );
}
