import type { Metadata } from "next";

import { DocumentListView } from "@/components/documents/document-list-view";

export const metadata: Metadata = {
  title: "Estimates",
  description: "Quotes and proposals awaiting a decision.",
};

export const dynamic = "force-dynamic";

/** `/estimates` — §4.4's quote list. Accepted estimates convert to invoices. */
export default async function EstimatesPage({ searchParams }: PageProps<"/estimates">) {
  return (
    <DocumentListView
      basePath="/estimates"
      title="Estimates"
      subtitle="Quotes sent for approval. An accepted estimate converts straight into an invoice."
      types={["estimate", "pro_forma"]}
      createType="estimate"
      searchParams={await searchParams}
      emptyTitle="No estimates yet"
      emptyDescription="Send a client a quote and it appears here until they accept or decline it."
    />
  );
}
