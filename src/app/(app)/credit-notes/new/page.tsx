import type { Metadata } from "next";

import { Button, EmptyState, PageHeader, TBody, TCell, TH, THead, TRow, Table, TextLink } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { listConvertibleDocuments } from "@/lib/documents/queries";
import { createCreditNoteAction } from "@/lib/document-types/actions";

export const metadata: Metadata = {
  title: "Credit an invoice",
  description: "Pick the invoice a credit note is raised against.",
};

export const dynamic = "force-dynamic";

/**
 * `/credit-notes/new` — the invoice picker behind "Credit an invoice".
 *
 * A credit note has to start from an issued invoice (§4.4), so the entry
 * point is a list of invoices rather than the blank editor: choosing one runs
 * `createCreditNoteAction`, which copies that invoice's lines with the sign
 * flipped and lands on the ordinary draft editor to review before issuing.
 */
export default async function NewCreditNotePage() {
  const user = await requireUser();

  if (!can(user, "create_document")) {
    return (
      <>
        <PageHeader title="Credit an invoice" />
        <EmptyState
          title="Your account cannot create documents"
          description="Raising a credit note needs the create-documents permission."
        />
      </>
    );
  }

  const invoices = await listConvertibleDocuments("invoice");

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href="/credit-notes" className="text-caption">
            ← Credit notes
          </TextLink>
        }
        title="Credit an invoice"
        subtitle="Pick the invoice this credits. Its lines are copied over with the amounts reversed, as a draft you can check before issuing."
      />

      {invoices.length === 0 ? (
        <EmptyState
          title="No invoice to credit yet"
          description="Only an issued invoice can be credited. Raise and issue one first."
          action={<TextLink href="/invoices">Go to invoices</TextLink>}
        />
      ) : (
        <div className="rounded-lg border border-hairline">
          <Table containerClassName="rounded-lg">
            <THead>
              <TRow>
                <TH>Invoice</TH>
                <TH>Client</TH>
                <TH />
              </TRow>
            </THead>
            <TBody>
              {invoices.map((invoice) => (
                <TRow key={invoice.id}>
                  <TCell rowHeader nowrap>
                    {invoice.number ?? "—"}
                  </TCell>
                  <TCell>{invoice.clientName ?? "No client"}</TCell>
                  <TCell className="text-right">
                    <form action={createCreditNoteAction.bind(null, invoice.id)}>
                      <Button type="submit" size="compact" variant="secondary">
                        Credit this invoice
                      </Button>
                    </form>
                  </TCell>
                </TRow>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </>
  );
}
