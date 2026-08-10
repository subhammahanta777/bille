import type { Metadata } from "next";

import { EmptyState, PageHeader, TextLink } from "@/components/ui";
import { listClients } from "@/lib/clients/queries";
import { getProductsForPicker } from "@/lib/products/queries";
import { todayIso } from "@/lib/recurring/types";

import { RecurringForm } from "./recurring-form";

export const metadata: Metadata = { title: "New recurring invoice" };
export const dynamic = "force-dynamic";

export default async function NewRecurringPage() {
  const [clientPage, products] = await Promise.all([
    listClients({ filter: "active", limit: 200 }),
    getProductsForPicker({ limit: 200 }),
  ]);

  return (
    <>
      <PageHeader
        eyebrow={<TextLink href="/recurring">← Recurring invoices</TextLink>}
        title="New recurring invoice"
        subtitle="Create a schedule from an active client and catalogue item."
      />
      {clientPage.rows.length === 0 || products.length === 0 ? (
        <EmptyState
          title="Add a client and product first"
          description="A recurring invoice needs both an active client and a catalogue item."
          action={<TextLink href={clientPage.rows.length === 0 ? "/clients/new" : "/products/new"}>Add the missing record</TextLink>}
        />
      ) : (
        <RecurringForm
          today={todayIso()}
          clients={clientPage.rows.map((client) => ({ id: client.id, label: `${client.companyName} (${client.currency})` }))}
          products={products.map((product) => ({ id: product.id, label: `${product.name} (${product.currency} ${product.unitPriceMajor})` }))}
        />
      )}
    </>
  );
}
