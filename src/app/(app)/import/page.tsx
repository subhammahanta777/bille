import type { Metadata } from "next";

import { PageHeader } from "@/components/ui";
import { hasRole, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings/queries";

import { ImportWizard } from "./import-wizard";
import { NotAllowed } from "./not-allowed";

export const metadata: Metadata = {
  title: "Import data",
  description: "Bring records in from a CSV.",
};


/**
 * The migration importer (§8 — "the business should export all current
 * clients and issued documents so historical records are preserved").
 */
export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const user = await requireUser();

  if (!hasRole(user, ["owner"])) {
    return (
      <>
        <PageHeader title="Import historical data" />
        <NotAllowed />
      </>
    );
  }

  const settings = await getSettings();

  return (
    <>
      <PageHeader
        title="Import historical data"
        subtitle="Bring the client directory and issued documents across from a CSV export — paid, unpaid and overdue statuses, running totals, and invoice numbering all carry over. Nothing is written until you review the preview."
      />
      <ImportWizard defaultCurrency={settings?.defaultCurrency ?? "GBP"} />
    </>
  );
}
