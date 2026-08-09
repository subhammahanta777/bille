import type { Metadata } from "next";

import { DocumentListView } from "@/components/documents/document-list-view";

export const metadata: Metadata = {
  title: "Purchase orders",
  description: "Orders raised with a supplier.",
};

export const dynamic = "force-dynamic";

/** `/purchase-orders` — §4.4's purchase order list. Points outwards: the
 * counterparty is a supplier, not a client. */
export default async function PurchaseOrdersPage({
  searchParams,
}: PageProps<"/purchase-orders">) {
  return (
    <DocumentListView
      basePath="/purchase-orders"
      title="Purchase orders"
      subtitle="What this business is buying, raised with a supplier."
      types={["purchase_order"]}
      createType="purchase_order"
      searchParams={await searchParams}
      emptyTitle="No purchase orders yet"
      emptyDescription="Raise a purchase order with a supplier and it lands here."
    />
  );
}
