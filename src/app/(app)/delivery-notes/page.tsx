import type { Metadata } from "next";

import { DocumentListView } from "@/components/documents/document-list-view";

export const metadata: Metadata = {
  title: "Delivery notes",
  description: "What was shipped, with no prices attached.",
};

export const dynamic = "force-dynamic";

/**
 * `/delivery-notes` — §4.4's delivery note list. The note itself carries no
 * prices (see `src/lib/document-types/field-visibility.ts`); the list's
 * amount and outstanding columns still show, because they describe the
 * shared line-item model, not what a printed note discloses to whoever signs
 * for the goods.
 */
export default async function DeliveryNotesPage({ searchParams }: PageProps<"/delivery-notes">) {
  return (
    <DocumentListView
      basePath="/delivery-notes"
      title="Delivery notes"
      subtitle="What was shipped. The printed note carries no prices."
      types={["delivery_note"]}
      createType="delivery_note"
      searchParams={await searchParams}
      emptyTitle="No delivery notes yet"
      emptyDescription="Record what was shipped to a client and it appears here."
    />
  );
}
