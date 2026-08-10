import type { Metadata } from "next";

import { QuotaBanner } from "@/components/billing/quota-banner";
import { DocumentListView } from "@/components/documents/document-list-view";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Invoices",
  description: "Issue and track invoices.",
};

export const dynamic = "force-dynamic";

/** `/invoices` — §4.2's invoice list, filtered to the one type. */
export default async function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  const user = await requireUser();
  return (
    <>
      <QuotaBanner businessId={user.businessId} />
      <DocumentListView
        basePath="/invoices"
        title="Invoices"
        subtitle="Everything billed, with what is still outstanding against it."
        types={["invoice"]}
        createType="invoice"
        searchParams={await searchParams}
        emptyTitle="No invoices yet"
        emptyDescription="Raise an invoice and it lands here, with its status tracked from draft through to paid."
      />
    </>
  );
}
