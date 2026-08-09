import type { Metadata } from "next";

import { DocumentListView } from "@/components/documents/document-list-view";

export const metadata: Metadata = {
  title: "Pro forma invoices",
  description: "Requests for payment ahead of the invoice.",
};

export const dynamic = "force-dynamic";

/** `/proforma` — §4.4's pro forma list, its own section off `/documents`. */
export default async function ProformaPage({ searchParams }: PageProps<"/proforma">) {
  return (
    <DocumentListView
      basePath="/proforma"
      title="Pro forma invoices"
      subtitle="Payment requested ahead of the invoice. Accept one to convert it straight into an invoice."
      types={["pro_forma"]}
      createType="pro_forma"
      searchParams={await searchParams}
      emptyTitle="No pro forma invoices yet"
      emptyDescription="Send a client a pro forma to request payment before the invoice is raised."
    />
  );
}
