import type { Metadata } from "next";

import { ButtonLink } from "@/components/ui";
import { DocumentListView } from "@/components/documents/document-list-view";
import { currentUserCan } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Credit notes",
  description: "Amounts credited back against an invoice.",
};

export const dynamic = "force-dynamic";

/**
 * `/credit-notes` — §4.4's credit note list.
 *
 * A credit note is always raised against an existing invoice (§4.4's "issued
 * AGAINST an existing invoice" — see `createCreditNoteAction`), so the create
 * button here skips the generic blank editor and goes straight to the
 * invoice picker at `/credit-notes/new`.
 */
export default async function CreditNotesPage({ searchParams }: PageProps<"/credit-notes">) {
  const canCreate = await currentUserCan("create_document");

  return (
    <>
      {canCreate ? (
        <div className="mb-md flex justify-end">
          <ButtonLink href="/credit-notes/new">Credit an invoice</ButtonLink>
        </div>
      ) : null}

      <DocumentListView
        basePath="/credit-notes"
        title="Credit notes"
        subtitle="Amounts credited back to a client, reducing what they still owe."
        types={["credit_note"]}
        searchParams={await searchParams}
        emptyTitle="No credit notes yet"
        emptyDescription="Credit an invoice and the note lands here, reducing that client's outstanding balance."
      />
    </>
  );
}
