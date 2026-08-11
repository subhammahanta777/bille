import { notFound, redirect } from "next/navigation";

import { PageHeader, TextLink } from "@/components/ui";
import { DocumentEditor, type CatalogueOption } from "@/components/documents/document-editor";
import { currentUserCan, requirePermission } from "@/lib/auth";
import { peekNextNumber } from "@/lib/documents/numbering";
import { getDocumentForEditing, listClientOptions } from "@/lib/documents/queries";
import type { EditorLine } from "@/lib/documents/schema";
import { DOCUMENT_TYPE_META } from "@/lib/documents/types";
import { getProductsForPicker } from "@/lib/products/queries";
import { getDocumentDefaults, listBrandAssets, listThemes } from "@/lib/settings/queries";

export const dynamic = "force-dynamic";

/**
 * `/documents/:id/edit` — reopen a draft.
 *
 * Only drafts are editable: an issued document has been shown to a client and
 * carries a number from a gapless sequence (§8), so it is corrected with a
 * credit note rather than rewritten. A request to edit one is redirected back to
 * the read-only view instead of being refused with an error, because there is a
 * useful place to send it.
 */
export default async function EditDocumentPage({
  params,
}: PageProps<"/documents/[documentId]/edit">) {
  const user = await requirePermission("edit_document");

  const { documentId } = await params;
  const loaded = await getDocumentForEditing(documentId);
  if (!loaded) notFound();

  const { document, lines } = loaded;
  if (document.status !== "draft") redirect(`/documents/${documentId}`);

  const [clients, defaults, catalogue, numberPreview, canIssue, themes, brandAssets] =
    await Promise.all([
      listClientOptions(),
      getDocumentDefaults(),
      getProductsForPicker({ limit: 100, currency: document.currency }),
      document.number
        ? Promise.resolve(document.number)
        : peekNextNumber(document.documentType, user.businessId),
      currentUserCan("send_document"),
      listThemes(),
      listBrandAssets(),
    ]);

  const options: CatalogueOption[] = catalogue.map((item) => ({
    id: item.id,
    name: item.name,
    lineDescription: item.lineDescription,
    unit: item.unit,
    unitPriceMajor: item.unitPriceMajor,
    taxRatePercent: item.taxRatePercent,
    currency: item.currency,
  }));

  const editorLines: EditorLine[] = lines.map((line) => ({
    key: line.id,
    productId: line.productId,
    description: line.description,
    quantity: trim(line.quantity),
    unit: line.unit ?? "",
    unitPrice: trim(line.unitPrice),
    discountPercent: trim(line.discountPercent),
    taxRatePercent: trim(line.taxRatePercent),
  }));

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href={`/documents/${documentId}`} className="text-caption">
            ← Back to the document
          </TextLink>
        }
        title={`Edit ${DOCUMENT_TYPE_META[document.documentType].label.toLowerCase()}`}
        subtitle="This document is still a draft, so everything on it can be changed."
      />

      <DocumentEditor
        documentId={document.id}
        initial={{
          documentType: document.documentType,
          clientId: document.clientId ?? "",
          issueDate: document.issueDate,
          deliveryDate: document.deliveryDate ?? "",
          dueDate: document.dueDate ?? "",
          currency: document.currency,
          reference: document.reference ?? "",
          notes: document.notes ?? "",
          footerText: document.footerText ?? "",
          paymentInstructions: document.paymentInstructions ?? "",
          depositPercent: document.depositPercent ?? "",
          themeId: document.themeId ?? "",
          brandAssetId: document.brandAssetId ?? "",
          layoutTemplateKey: document.layoutTemplateKey ?? "",
          lines: editorLines,
        }}
        clients={clients}
        catalogue={options}
        themes={themes}
        brandAssets={brandAssets}
        numberPreview={numberPreview}
        defaultTaxRatePercent={defaults.taxRatePercent}
        defaultPaymentTermsDays={defaults.paymentTermsDays}
        canIssue={canIssue}
      />
    </>
  );
}

/**
 * Postgres hands `numeric` back padded to its scale ("18.500000"). The editor
 * shows what was typed, so the padding comes off — as a string operation, never
 * through `Number()`, which would put a stored decimal through a float.
 */
function trim(value: string): string {
  if (!value.includes(".")) return value;
  const trimmed = value.replace(/0+$/, "").replace(/\.$/, "");
  return trimmed === "" ? "0" : trimmed;
}
