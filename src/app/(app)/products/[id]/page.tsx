import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Card, PageHeader, SectionDivider, TextLink } from "@/components/ui";
import { requirePermission } from "@/lib/auth/rbac";
import { formatPriceForInput } from "@/lib/products/pricing";
import {
  getCatalogueDefaults,
  getProductById,
  listCatalogueCurrencies,
} from "@/lib/products/queries";
import { emptyProductFormValues, mergeCurrencyOptions } from "@/lib/products/schema";

import { ProductActions } from "../product-actions";
import { ProductForm } from "../product-form";

export const metadata: Metadata = {
  title: "Edit catalogue item",
};

/**
 * Edit one catalogue entry.
 *
 * The stored price is integer minor units; the form shows major units, so it is
 * rendered back through `formatPriceForInput` — the exact inverse of what the
 * Server Action does on the way in, and the pair is what `pricing.test.ts`
 * round-trips.
 *
 * Deleting lives below the form rather than inside it, so a stray Enter in a
 * text field can never trigger it, and so the two live in different visual
 * registers: saving is the primary pill, deleting is a text button behind a
 * confirm.
 */
export default async function EditProductPage({ params }: PageProps<"/products/[id]">) {
  await requirePermission("manage_products");

  const { id } = await params;
  const product = await getProductById(id);
  if (!product) notFound();

  const [defaults, used] = await Promise.all([
    getCatalogueDefaults(),
    listCatalogueCurrencies(),
  ]);

  return (
    <>
      <PageHeader
        eyebrow={<TextLink href="/products">← Products and services</TextLink>}
        title={product.name}
        subtitle={product.isActive ? undefined : "This item is inactive."}
      />

      <ProductForm
        productId={product.id}
        initialValues={emptyProductFormValues({
          name: product.name,
          description: product.description ?? "",
          sku: product.sku ?? "",
          defaultUnit: product.unit,
          currency: product.unitPrice.currency,
          defaultUnitPrice: formatPriceForInput(
            product.unitPrice.amount,
            product.unitPrice.currency,
          ),
          defaultTaxRatePercent: product.taxRatePercent,
          isActive: product.isActive,
        })}
        currencyOptions={mergeCurrencyOptions(
          defaults.currency,
          product.unitPrice.currency,
          used,
        )}
        taxRateOptions={defaults.taxRateOptions}
        submitLabel="Save changes"
      />

      <SectionDivider spacing="md" />

      <Card padding="md" tone="parchment">
        <div className="flex flex-col gap-sm md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <h2 className="font-display text-body-strong text-ink">Remove this item</h2>
            <p className="mt-xxs max-w-[62ch] text-caption text-ink-muted-80">
              Deactivating keeps the item on documents that already use it and stops it being
              offered on new lines. Deleting removes the catalogue entry outright — issued
              documents keep their own copy of the description, unit and price, but lose the
              link back to the catalogue.
            </p>
          </div>

          <ProductActions
            productId={product.id}
            name={product.name}
            isActive={product.isActive}
            redirectAfterDelete="/products"
            showEditLink={false}
            className="shrink-0 md:items-end"
          />
        </div>
      </Card>
    </>
  );
}
