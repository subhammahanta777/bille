import { DocumentDetailView } from "@/components/documents/document-detail-view";

export const dynamic = "force-dynamic";

/**
 * `/invoices/:id`.
 *
 * The same surface as `/documents/:id`, under the invoice section of the IA —
 * `documentHref()` in `src/lib/clients/format.ts` sends invoices here and
 * everything else to `/documents/:id`, so both addresses have to resolve. One
 * component renders both.
 */
export default async function InvoicePage({ params }: PageProps<"/invoices/[documentId]">) {
  const { documentId } = await params;
  return <DocumentDetailView documentId={documentId} />;
}
