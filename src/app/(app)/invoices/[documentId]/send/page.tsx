import { SendDocumentView } from "@/lib/delivery/send-view";

export const dynamic = "force-dynamic";

/** `/invoices/:id/send` — compose and send this invoice to its client. */
export default async function InvoiceSendPage({
  params,
}: PageProps<"/invoices/[documentId]/send">) {
  const { documentId } = await params;
  return <SendDocumentView documentId={documentId} backHref={`/invoices/${documentId}`} />;
}
