import type { Metadata } from "next";

import { Card, PageHeader, TextLink } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { IMPORT_FIELDS } from "@/lib/clients/csv";

import { ImportWizard } from "./import-wizard";
import { NotAllowed } from "../not-allowed";

export const metadata: Metadata = {
  title: "Import clients",
  description: "Bring clients in from a CSV.",
};


/**
 * Bulk client import (§4.6, and §8 — the existing directory has to be brought
 * across before the new system becomes the system of record).
 */
export const dynamic = "force-dynamic";

export default async function ImportClientsPage() {
  const user = await requireUser();

  if (!can(user, "manage_clients")) {
    return (
      <>
        <PageHeader title="Import clients" eyebrow={<TextLink href="/clients">Clients</TextLink>} />
        <NotAllowed description="Your account cannot change the client directory, so it cannot run an import." />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Import clients"
        subtitle="Bring a whole directory across from a CSV export. Nothing is written until you have checked the preview."
        eyebrow={<TextLink href="/clients">Clients</TextLink>}
      />

      <div className="grid grid-cols-1 gap-md xl:grid-cols-[minmax(0,1fr)_300px]">
        <ImportWizard />

        <Card padding="md" tone="parchment" className="h-fit">
          <h2 className="font-display text-body-strong text-ink">Recognised columns</h2>
          <p className="mt-xxs text-caption text-ink-muted-80">
            Headers matching these names are matched up automatically. Anything else can be matched
            by hand.
          </p>
          <ul className="mt-sm flex flex-col gap-xs">
            {IMPORT_FIELDS.map((field) => (
              <li key={field.key} className="text-caption text-ink-muted-80">
                <span className="text-caption-strong text-ink">{field.label}</span>
                {field.required ? " (required)" : ""}
                <span className="block text-ink-muted-48">{field.aliases.join(", ")}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
