import type { Metadata } from "next";

import { ButtonLink, Card, Table, TBody, TCell, TH, THead, TRow } from "@/components/ui";
import { requireWizardAccess } from "@/lib/accounts/setup";
import { defaultScheme, renderNumber } from "@/lib/documents/numbering";
import { DOCUMENT_TYPE_META, DOCUMENT_TYPES } from "@/lib/documents/types";

import { StepShell } from "../step-shell";

export const metadata: Metadata = { title: "Numbering — Finvoyce setup" };

/**
 * Numbering needs no setup at all — `getNumberingSchemes()` already falls
 * back to `defaultScheme()` for any document type settings has never seen —
 * so this step is a preview, not a form. Continuing an existing sequence
 * (migrating off another system) is a Settings → Numbering job, since it
 * needs a specific starting value per type rather than a wizard default.
 */
export default async function SetupNumberingPage() {
  await requireWizardAccess();

  return (
    <Card padding="lg">
      <StepShell
        step={4}
        title="Numbering"
        description="Every document type already has a sensible scheme. Change it any time in Settings."
      >
        <div className="overflow-x-auto rounded-sm border border-hairline">
          <Table>
            <THead>
              <TRow>
                <TH>Document type</TH>
                <TH>First number</TH>
              </TRow>
            </THead>
            <TBody>
              {DOCUMENT_TYPES.map((type) => {
                const scheme = defaultScheme(type);
                return (
                  <TRow key={type}>
                    <TCell>{DOCUMENT_TYPE_META[type].label}</TCell>
                    <TCell numeric>{renderNumber(scheme, 1)}</TCell>
                  </TRow>
                );
              })}
            </TBody>
          </Table>
        </div>

        <p className="mt-md text-caption text-ink-muted-80">
          Migrating from another system and need to continue an existing sequence? Set the next number per
          document type later in Settings → Numbering.
        </p>

        <div className="mt-md flex justify-end">
          <ButtonLink href="/setup/branding">Continue</ButtonLink>
        </div>
      </StepShell>
    </Card>
  );
}
