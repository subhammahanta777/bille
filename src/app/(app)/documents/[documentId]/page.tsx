import type { Metadata } from "next";

import { DocumentDetailView } from "@/components/documents/document-detail-view";
import { getDocumentDetail } from "@/lib/documents/queries";
import { DOCUMENT_TYPE_META } from "@/lib/documents/types";

export const dynamic = "force-dynamic";

/**
 * Names the document in the tab title — "INV-26-004", or "Invoice draft"
 * before a number is allocated.
 *
 * These pages inherited the root default, so every document in a browser's
 * history read "finvoyce — Make an invoice, free" and was impossible to tell
 * apart. `getDocumentDetail` is business-scoped and React dedupes it against
 * the render below, so this adds no query.
 */
export async function generateMetadata({
  params,
}: PageProps<"/documents/[documentId]">): Promise<Metadata> {
  const { documentId } = await params;
  const detail = await getDocumentDetail(documentId).catch(() => null);
  if (!detail) return { title: "Document" };

  const label = DOCUMENT_TYPE_META[detail.documentType].label;
  return { title: detail.number ?? `${label} draft` };
}

/** `/documents/:id` — the canonical document detail page for every type. */
export default async function DocumentPage({ params }: PageProps<"/documents/[documentId]">) {
  const { documentId } = await params;
  return <DocumentDetailView documentId={documentId} />;
}
