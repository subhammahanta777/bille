import type { Metadata } from "next";

import {
  Card,
  CardHeader,
  PageHeader,
  SectionDivider,
  TBody,
  TCell,
  TH,
  THead,
  TRow,
  Table,
  TextLink,
} from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { DOCUMENT_TYPE_META, formatDate } from "@/lib/documents/types";
import { listDocuments } from "@/lib/documents/queries";
import { DOWNLOADABLE_DATASETS } from "@/lib/export/datasets";

export const metadata: Metadata = {
  title: "Exports",
  description: "CSV exports, document PDFs and the full backup archive.",
};

export const dynamic = "force-dynamic";

/**
 * `/exports` (§6 — "data export in open formats... so the business is never
 * locked in"; §5.1.4 — branding must survive a restore).
 *
 * Gated on `export_data`, which the owner and the accountant hold and a team
 * member does not (§3) — the same rule the download routes enforce again,
 * independently, at the data layer. A denied request here becomes the
 * application's normal error screen rather than a silently empty page.
 */
/**
 * The export list, grouped.
 *
 * Twelve datasets in one flat table asked the reader to work out for
 * themselves that "Document line items" and "Themes" are different kinds of
 * thing. `sensitivity` already recorded that distinction — it was only ever
 * rendered as a badge on individual rows — so the grouping is that field,
 * surfaced as headings rather than repeated per row. The badge is gone with
 * it: a "Financial" chip on every row of a section titled "Financial records"
 * is noise.
 */
const EXPORT_GROUPS: readonly {
  sensitivity: "records" | "financial" | "branding";
  title: string;
  description: string;
}[] = [
  {
    sensitivity: "records",
    title: "Business records",
    description: "Who you work with, and what you have sent them.",
  },
  {
    sensitivity: "financial",
    title: "Financial records",
    description: "Money, and the rows money is calculated from. Keep these with your accounts.",
  },
  {
    sensitivity: "branding",
    title: "Branding",
    description: "How your documents look. The image files themselves are in the full backup below.",
  },
];

export default async function ExportsPage() {
  await requirePermission("export_data");

  const recentDocuments = await listDocuments({ pageSize: 8 });

  return (
    <>
      <PageHeader
        title="Exports & backups"
        subtitle="Every record in open formats, so this data is never locked in."
      />

      <Card>
        <CardHeader
          title="Export data as CSV"
          description="RFC 4180: comma-separated, UTF-8, one file per record type. Spreadsheet-formula fields are neutralised on the way out."
        />
        {EXPORT_GROUPS.map((group) => {
          const rows = DOWNLOADABLE_DATASETS.filter((d) => d.sensitivity === group.sensitivity);
          if (rows.length === 0) return null;

          return (
            <section key={group.sensitivity} className="mt-lg">
              <h3 className="text-caption-strong text-ink">{group.title}</h3>
              <p className="mt-xxs text-caption text-ink-muted-80">{group.description}</p>

              <Table className="mt-sm">
                <THead>
                  <TRow>
                    <TH>Dataset</TH>
                    <TH>Contains</TH>
                    <TH numeric>Download</TH>
                  </TRow>
                </THead>
                <TBody>
                  {rows.map((dataset) => (
                    <TRow key={dataset.id}>
                      <TCell rowHeader>{dataset.label}</TCell>
                      <TCell className="text-ink-muted-80">{dataset.description}</TCell>
                      <TCell numeric>
                        <TextLink
                          href={`/exports/download/${dataset.id}`}
                          className="whitespace-nowrap"
                        >
                          Download .csv
                        </TextLink>
                      </TCell>
                    </TRow>
                  ))}
                </TBody>
              </Table>
            </section>
          );
        })}
      </Card>

      <SectionDivider className="my-xl" />

      <Card>
        <CardHeader
          title="Full backup"
          description="Every dataset above, every dataset kept for restore only (numbering sequences, users, recurring templates), every uploaded logo and receipt, and a SCHEMA.md that documents every column — zipped."
        />
        <p className="mt-md">
          <TextLink href="/exports/backup" className="whitespace-nowrap">
            Download full backup (.zip)
          </TextLink>
        </p>
        <p className="mt-sm text-caption text-ink-muted-48">
          Restoring branding after moving hosts needs the image files, not just the database row that
          points at them — this archive carries both, under{" "}
          <code className="text-fine-print">assets/brand/</code>.
        </p>
      </Card>

      <SectionDivider className="my-xl" />

      <Card padding="none">
        <div className="px-lg pt-lg">
          <CardHeader
            title="Document PDFs"
            description="Rendered through the same theme and layout as the on-screen preview and the emailed copy."
          />
        </div>
        {recentDocuments.rows.length === 0 ? (
          <p className="px-lg pb-lg pt-md text-ink-muted-80">
            No documents yet — once one is created, it appears here with a PDF link.
          </p>
        ) : (
          <Table containerClassName="mt-md rounded-lg">
            <THead>
              <TRow>
                <TH>Document</TH>
                <TH>Client</TH>
                <TH>Issued</TH>
                <TH numeric>Download</TH>
              </TRow>
            </THead>
            <TBody>
              {recentDocuments.rows.map((row) => (
                <TRow key={row.id}>
                  <TCell rowHeader>
                    {DOCUMENT_TYPE_META[row.documentType].label} {row.number ?? "(draft)"}
                  </TCell>
                  <TCell className="text-ink-muted-80">{row.clientName ?? "—"}</TCell>
                  <TCell className="text-ink-muted-80">{formatDate(row.issueDate)}</TCell>
                  <TCell numeric>
                    <TextLink href={`/exports/documents/${row.id}/pdf`} className="whitespace-nowrap">
                      Download PDF
                    </TextLink>
                  </TCell>
                </TRow>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
