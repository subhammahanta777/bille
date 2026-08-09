import type { Metadata } from "next";

import { TextLink } from "@/components/ui";
import { DocumentListView } from "@/components/documents/document-list-view";

export const metadata: Metadata = {
  title: "All documents",
  description: "Every document type in one list.",
};

export const dynamic = "force-dynamic";

/**
 * `/documents` — every type in one place (§4.4): invoices, estimates, pro
 * formas, purchase orders, delivery notes and credit notes.
 *
 * Pro formas, purchase orders, delivery notes and credit notes each also get
 * their own filtered section — the same relationship `/invoices` and
 * `/estimates` already have to this list. Those sections have no entry in
 * the shell nav (`src/components/shell/nav-routes.ts` is out of bounds for a
 * feature agent), so the links live here instead.
 */
export default async function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  return (
    <>
      <nav aria-label="Document types" className="mb-md flex flex-wrap items-center gap-sm">
        <TextLink href="/proforma">Pro forma invoices</TextLink>
        <TextLink href="/purchase-orders">Purchase orders</TextLink>
        <TextLink href="/delivery-notes">Delivery notes</TextLink>
        <TextLink href="/credit-notes">Credit notes</TextLink>
      </nav>

      <DocumentListView
        basePath="/documents"
        title="All documents"
        subtitle="Every invoice, estimate, pro forma, purchase order, delivery note and credit note."
        searchParams={await searchParams}
        emptyTitle="No documents yet"
        emptyDescription="Anything you raise — an invoice, an estimate, a credit note — is listed here."
      />
    </>
  );
}
