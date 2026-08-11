import type { Metadata } from "next";

import { ButtonLink, EmptyState, PageHeader, TextLink } from "@/components/ui";
import { DocumentEditor, type CatalogueOption } from "@/components/documents/document-editor";
import { can, currentUserCan, requireUser } from "@/lib/auth";
import { listClientOptions } from "@/lib/documents/queries";
import { peekNextNumber } from "@/lib/documents/numbering";
import { blankLine } from "@/lib/documents/schema";
import {
  DOCUMENT_TYPE_META,
  addDaysIso,
  isDocumentType,
  todayIso,
  type DocumentType,
} from "@/lib/documents/types";
import { getProductsForPicker } from "@/lib/products/queries";
import { getDocumentDefaults, listBrandAssets, listThemes } from "@/lib/settings/queries";

export const metadata: Metadata = {
  title: "New document",
  description: "Create an invoice, estimate or other document.",
};

export const dynamic = "force-dynamic";

/**
 * `/invoices/new` — the persistent "New invoice" call to action in the sub-nav
 * lands here. `?type=estimate` (or any other document type) starts the same
 * editor on a different type, which is how the estimate list's own create
 * button works; §4.4 asks for one line-item model shared across every type, and
 * this is that model with one editor on top of it.
 */
/**
 * One line per document type.
 *
 * This route serves every type, and the single shared subtitle was written for
 * invoices — an estimate is not "issued", it is sent for a decision, and a
 * delivery note has nothing to issue at all. Generic reuse made the estimate
 * editor read like the invoice editor with the wrong heading.
 */
const NEW_DOCUMENT_SUBTITLES: Record<DocumentType, string> = {
  invoice: "Pick a client, add the lines, and save it as a draft or issue it straight away.",
  estimate: "Prepare a quote, save it as a draft, or send it to the client for a decision.",
  pro_forma: "Set out what you propose to charge, before there is an invoice to pay.",
  credit_note: "Record what is being credited back, and against which client.",
  purchase_order: "Record what you are ordering, from whom, and at what price.",
  delivery_note: "List what is being delivered. No prices, no payment.",
};

export default async function NewDocumentPage({ searchParams }: PageProps<"/invoices/new">) {
  const user = await requireUser();

  /*
   * Checked here so the refusal is readable. `requirePermission` alone would
   * throw into the error boundary, and Next replaces a server error's message
   * with a digest in production — an accountant would read "something went
   * wrong" rather than the reason. `saveDocumentAction` re-checks
   * `create_document` regardless of what rendered, which is the real control.
   */
  if (!can(user, "create_document")) {
    return (
      <>
        <PageHeader title="New document" />
        <EmptyState
          title="Your account cannot create documents"
          description="Raising invoices and estimates needs the create-documents permission. You can still read every document and its history."
        />
      </>
    );
  }

  const params = await searchParams;
  const requested = Array.isArray(params.type) ? params.type[0] : params.type;
  const documentType: DocumentType = isDocumentType(requested) ? requested : "invoice";

  const [clients, defaults, catalogue, numberPreview, canIssue, canManageClients, themes, brandAssets] =
    await Promise.all([
      listClientOptions(),
      getDocumentDefaults(),
      getProductsForPicker({ limit: 100 }),
      peekNextNumber(documentType, user.businessId),
      currentUserCan("send_document"),
      currentUserCan("manage_clients"),
      listThemes(),
      listBrandAssets(),
    ]);

  /*
   * A document must name a client, and the editor offers them as a fixed list
   * with no way to create one inline. On a brand-new account that list is
   * empty, which made this page a dead end: the form rendered in full, the
   * client dropdown had nothing in it, and saving was impossible with nothing
   * on screen explaining why or where to go. Say so, and point at the one
   * route that resolves it.
   */
  if (clients.length === 0) {
    return (
      <>
        <PageHeader
          eyebrow={
            <TextLink href="/documents" className="text-caption">
              ← All documents
            </TextLink>
          }
          title={`New ${DOCUMENT_TYPE_META[documentType].label.toLowerCase()}`}
        />
        <EmptyState
          title="Add a client first"
          description={
            canManageClients
              ? `Every ${DOCUMENT_TYPE_META[documentType].label.toLowerCase()} is addressed to a client, and this account does not have one yet. Add a client and you can raise this document straight away.`
              : `Every ${DOCUMENT_TYPE_META[documentType].label.toLowerCase()} is addressed to a client. Ask an owner or team member with client access to add one first.`
          }
          action={canManageClients ? (
            <div className="flex flex-wrap items-center justify-center gap-sm">
              <ButtonLink href="/clients/new">Add a client</ButtonLink>
              <ButtonLink href="/clients/import" variant="secondary">
                Import from CSV
              </ButtonLink>
            </div>
          ) : undefined}
        />
      </>
    );
  }

  const issueDate = todayIso();

  const options: CatalogueOption[] = catalogue.map((item) => ({
    id: item.id,
    name: item.name,
    lineDescription: item.lineDescription,
    unit: item.unit,
    unitPriceMajor: item.unitPriceMajor,
    taxRatePercent: item.taxRatePercent,
    currency: item.currency,
  }));

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href="/documents" className="text-caption">
            ← All documents
          </TextLink>
        }
        title={`New ${DOCUMENT_TYPE_META[documentType].label.toLowerCase()}`}
        subtitle={NEW_DOCUMENT_SUBTITLES[documentType]}
      />

      <DocumentEditor
        initial={{
          documentType,
          clientId: "",
          issueDate,
          deliveryDate: "",
          dueDate: addDaysIso(issueDate, defaults.paymentTermsDays),
          currency: defaults.currency,
          reference: "",
          notes: defaults.notes,
          footerText: defaults.footerText,
          paymentInstructions: "",
          depositPercent: "",
          themeId: "",
          brandAssetId: "",
          layoutTemplateKey: "",
          lines: [blankLine(defaults.taxRatePercent)],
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
