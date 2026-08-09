import type { Metadata } from "next";

import { PageHeader, TextLink } from "@/components/ui";
import { currentUserCan, requireUser } from "@/lib/auth";
import { getNumberingSchemes, getNumberingState } from "@/lib/settings/queries";

import { NumberingForm } from "./numbering-form";

export const metadata: Metadata = {
  title: "Numbering",
  description: "Numbering scheme per document type, and the continuity starting value.",
};

export const dynamic = "force-dynamic";

/**
 * `/settings/numbering` — §4.2's "configurable scheme" and §8's numbering
 * continuity requirement.
 *
 * Reading is open to any signed-in user — the invoice editor shows the next
 * number it will allocate. Saving either the scheme or a sequence's starting
 * value is `manage_settings`, checked again inside each action.
 */
export default async function NumberingSettingsPage() {
  await requireUser();

  const [schemes, state, canEdit] = await Promise.all([
    getNumberingSchemes(),
    getNumberingState(),
    currentUserCan("manage_settings"),
  ]);

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href="/settings" className="text-caption">
            ← Settings
          </TextLink>
        }
        title="Numbering"
        subtitle="One scheme per document type, and where each sequence currently stands."
      />

      <NumberingForm schemes={schemes} state={state} canEdit={canEdit} />
    </>
  );
}
