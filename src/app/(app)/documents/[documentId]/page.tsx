import { DocumentDetailView } from "@/components/documents/document-detail-view";

export const dynamic = "force-dynamic";

/** `/documents/:id` — the canonical document detail page for every type. */
export default async function DocumentPage({ params }: PageProps<"/documents/[documentId]">) {
  const { documentId } = await params;
  return <DocumentDetailView documentId={documentId} />;
}
