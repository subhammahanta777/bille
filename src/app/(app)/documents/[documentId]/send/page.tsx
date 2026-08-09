import { SendDocumentView } from "@/lib/delivery/send-view";

export const dynamic = "force-dynamic";

/** `/documents/:id/send` — compose and send this document to its client. */
export default async function DocumentSendPage({
  params,
}: PageProps<"/documents/[documentId]/send">) {
  const { documentId } = await params;
  return <SendDocumentView documentId={documentId} backHref={`/documents/${documentId}`} />;
}
