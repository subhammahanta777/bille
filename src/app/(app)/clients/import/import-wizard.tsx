"use client";

import { useMemo, useRef, useState, useTransition } from "react";

import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardHeader,
  Checkbox,
  Select,
  TBody,
  TCell,
  TH,
  THead,
  TRow,
  Table,
  TextButton,
  Textarea,
  buttonClasses,
} from "@/components/ui";
import { importClientsAction, type ImportReport } from "@/lib/clients/actions";
import {
  CSV_DELIMITERS,
  IMPORT_FIELDS,
  buildImportRows,
  detectDelimiter,
  guessColumnMapping,
  missingRequiredFields,
  parseCsvTable,
  summariseImportRows,
  type ColumnMapping,
} from "@/lib/clients/csv";
import { CLIENT_FIELD_LABELS } from "@/lib/clients/schema";

/**
 * Bulk CSV import with a column-mapping preview and a per-row report
 * (§4.6 — "importing clients in bulk (for example from CSV)").
 *
 * The file is parsed **in the browser** so the mapping preview is instant and
 * the file never has to round-trip just to be looked at. The server re-parses
 * and re-validates the same text before it writes anything — the preview is a
 * convenience, not a source of truth.
 */
const DELIMITER_LABELS: Record<string, string> = {
  ",": "Comma  ,",
  ";": "Semicolon  ;",
  "\t": "Tab",
  "|": "Pipe  |",
};

const PREVIEW_ROWS = 8;
const UNMAPPED = "";

export function ImportWizard() {
  const fileInput = useRef<HTMLInputElement>(null);

  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [delimiter, setDelimiter] = useState<string>(",");
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [skipExisting, setSkipExisting] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [pending, startTransition] = useTransition();

  const table = useMemo(
    () => (csv.trim() === "" ? null : parseCsvTable(csv, delimiter)),
    [csv, delimiter],
  );

  const rows = useMemo(
    () => (table ? buildImportRows(table, mapping) : []),
    [table, mapping],
  );

  const summary = useMemo(() => summariseImportRows(rows), [rows]);
  const missing = missingRequiredFields(mapping);

  /** Load a document: detect its delimiter, then guess the column mapping. */
  const loadCsv = (text: string, name: string | null) => {
    const detected = detectDelimiter(text);
    const parsed = parseCsvTable(text, detected);

    setCsv(text);
    setFileName(name);
    setDelimiter(detected);
    setMapping(guessColumnMapping(parsed.headers));
    setReport(null);
    setSubmitError(null);
    setReadError(parsed.headers.length === 0 ? "That file has no header row." : null);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setReadError(null);
    try {
      loadCsv(await file.text(), file.name);
    } catch {
      setReadError("That file could not be read. Save it as UTF-8 CSV and try again.");
    }
  };

  const onDelimiterChange = (next: string) => {
    setDelimiter(next);
    setMapping(guessColumnMapping(parseCsvTable(csv, next).headers));
  };

  const reset = () => {
    setCsv("");
    setFileName(null);
    setMapping({});
    setReport(null);
    setSubmitError(null);
    setReadError(null);
    if (fileInput.current) fileInput.current.value = "";
  };

  const submit = () => {
    setSubmitError(null);
    startTransition(async () => {
      const result = await importClientsAction({ csv, delimiter, mapping, skipExisting });
      if (result.ok) {
        setReport(result.report);
      } else {
        setSubmitError(result.message);
      }
    });
  };

  /* ---------------------------------------------------------------- report */

  if (report) {
    return <ImportReportView report={report} onReset={reset} />;
  }

  /* ---------------------------------------------------------------- wizard */

  return (
    <div className="flex flex-col gap-md">
      <Card padding="md">
        <CardHeader
          title="1. Choose a file"
          description="A CSV export with a header row. Quoted fields and embedded commas are handled."
        />

        <div className="mt-md flex flex-wrap items-center gap-sm">
          <label className={buttonClasses({ variant: "secondary", size: "compact" })}>
            {fileName ? "Choose another file" : "Choose CSV file"}
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv,text/plain"
              className="sr-only"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
          </label>

          {fileName ? (
            <span className="text-caption text-ink-muted-80">{fileName}</span>
          ) : (
            <span className="text-caption text-ink-muted-48">No file chosen</span>
          )}

          {csv !== "" ? (
            <TextButton className="text-caption" onClick={reset}>
              Start over
            </TextButton>
          ) : null}
        </div>

        <details className="mt-md">
          <summary className="cursor-pointer text-caption text-primary">
            Or paste the CSV text instead
          </summary>
          <Textarea
            containerClassName="mt-sm"
            label="CSV text"
            rows={6}
            value={csv}
            spellCheck={false}
            onChange={(event) => loadCsv(event.target.value, fileName)}
            hint="Everything is parsed in your browser first, so nothing is sent until you press Import."
          />
        </details>

        {readError ? (
          <p role="alert" className="mt-sm text-caption-strong text-ink">
            <span aria-hidden="true">! </span>
            {readError}
          </p>
        ) : null}
      </Card>

      {table && table.headers.length > 0 ? (
        <>
          <Card padding="md">
            <CardHeader
              title="2. Match the columns"
              description="Company name is required. Everything else is optional — leave a field unmatched to skip it."
              action={
                <Select
                  aria-label="Column separator"
                  className="min-w-[160px]"
                  value={delimiter}
                  onChange={(event) => onDelimiterChange(event.target.value)}
                  options={CSV_DELIMITERS.map((value) => ({
                    value,
                    label: DELIMITER_LABELS[value] ?? value,
                  }))}
                />
              }
            />

            <div className="mt-md grid grid-cols-1 gap-sm md:grid-cols-2 xl:grid-cols-3">
              {IMPORT_FIELDS.map((field) => (
                <Select
                  key={field.key}
                  label={field.label}
                  required={field.required}
                  value={mapping[field.key] === undefined ? UNMAPPED : String(mapping[field.key])}
                  error={
                    field.required && mapping[field.key] === undefined
                      ? "Match this to a column."
                      : undefined
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    setMapping((current) => {
                      const next = { ...current };
                      if (value === UNMAPPED) delete next[field.key];
                      else next[field.key] = Number(value);
                      return next;
                    });
                  }}
                >
                  <option value={UNMAPPED}>Not imported</option>
                  {table.headers.map((header, index) => (
                    <option key={`${header}-${index}`} value={index}>
                      {header === "" ? `Column ${index + 1}` : header}
                    </option>
                  ))}
                </Select>
              ))}
            </div>
          </Card>

          <Card padding="md">
            <CardHeader
              title="3. Check the preview"
              description={`${summary.total} ${summary.total === 1 ? "row" : "rows"} found. ${summary.valid} ready to import, ${summary.invalid} with problems.`}
              action={
                <div className="flex items-center gap-xs">
                  <Badge tone="strong">{summary.valid} ready</Badge>
                  {summary.invalid > 0 ? (
                    // Never `inverted`: the ink fill is reserved for overdue
                    // documents, and reusing it here would dilute the one
                    // semantic signal the system has.
                    <Badge tone="strong">{summary.invalid} to fix</Badge>
                  ) : null}
                </div>
              }
            />

            <div className="mt-md rounded-lg border border-hairline">
              <Table>
                <THead>
                  <TRow>
                    <TH numeric nowrap>
                      Row
                    </TH>
                    <TH>Company</TH>
                    <TH>Contact</TH>
                    <TH>Email</TH>
                    <TH>Result</TH>
                  </TRow>
                </THead>
                <TBody>
                  {rows.slice(0, PREVIEW_ROWS).map((row) => (
                    <TRow key={row.index}>
                      <TCell numeric nowrap>
                        {row.lineNumber}
                      </TCell>
                      <TCell>{row.values.companyName ?? "—"}</TCell>
                      <TCell>{row.values.contactPerson ?? "—"}</TCell>
                      <TCell>{row.values.email ?? "—"}</TCell>
                      <TCell>
                        {row.status === "valid" ? (
                          <Badge tone="neutral">Ready</Badge>
                        ) : (
                          <span className="text-caption-strong text-ink">
                            <span aria-hidden="true">! </span>
                            {row.errors.join(" ")}
                          </span>
                        )}
                      </TCell>
                    </TRow>
                  ))}
                </TBody>
              </Table>

              {rows.length > PREVIEW_ROWS ? (
                <p className="border-t border-hairline px-sm py-xs text-caption text-ink-muted-80">
                  Showing the first {PREVIEW_ROWS} of {rows.length} rows. Every row is validated
                  again on import.
                </p>
              ) : null}
            </div>

            <div className="mt-md flex flex-col gap-sm">
              <Checkbox
                checked={skipExisting}
                onChange={(event) => setSkipExisting(event.target.checked)}
                label="Skip rows that match a client already in the directory"
                hint="Matched on email address, or on company name when there is no email."
              />

              {submitError ? (
                <p role="alert" className="text-caption-strong text-ink">
                  <span aria-hidden="true">! </span>
                  {submitError}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-sm">
                <Button
                  onClick={submit}
                  disabled={pending || summary.valid === 0 || missing.length > 0}
                >
                  {pending
                    ? "Importing…"
                    : `Import ${summary.valid} ${summary.valid === 1 ? "client" : "clients"}`}
                </Button>
                <ButtonLink href="/clients" variant="secondary">
                  Cancel
                </ButtonLink>

                {missing.length > 0 ? (
                  <span className="text-caption text-ink-muted-80">
                    Match a column to {missing.map((key) => CLIENT_FIELD_LABELS[key]).join(", ")}{" "}
                    first.
                  </span>
                ) : null}
              </div>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Report                                                                     */
/* -------------------------------------------------------------------------- */

function ImportReportView({ report, onReset }: { report: ImportReport; onReset: () => void }) {
  const problems = report.rows.filter((row) => row.outcome !== "imported");

  return (
    <div className="flex flex-col gap-md">
      <Card padding="md">
        <CardHeader
          title="Import finished"
          description="Every row was validated on the server before it was written."
        />

        <dl className="mt-md grid grid-cols-1 gap-sm sm:grid-cols-3">
          <ReportTotal label="Imported" value={report.imported} />
          <ReportTotal label="Skipped" value={report.skipped} />
          <ReportTotal label="Failed" value={report.failed} />
        </dl>

        <div className="mt-md flex flex-wrap items-center gap-sm">
          <ButtonLink href="/clients">Back to clients</ButtonLink>
          <Button variant="secondary" onClick={onReset}>
            Import another file
          </Button>
        </div>
      </Card>

      {problems.length > 0 ? (
        <Card padding="md">
          <CardHeader
            title={`${problems.length} ${problems.length === 1 ? "row needs" : "rows need"} attention`}
            description="Fix these in the spreadsheet and import the file again — imported rows will be skipped as duplicates."
          />

          <div className="mt-md rounded-lg border border-hairline">
            <Table>
              <THead>
                <TRow>
                  <TH numeric nowrap>
                    Row
                  </TH>
                  <TH>Company</TH>
                  <TH nowrap>Outcome</TH>
                  <TH>Reason</TH>
                </TRow>
              </THead>
              <TBody>
                {problems.map((row) => (
                  <TRow key={`${row.index}-${row.lineNumber}`}>
                    <TCell numeric nowrap>
                      {row.lineNumber}
                    </TCell>
                    <TCell>{row.companyName}</TCell>
                    <TCell nowrap>
                      <Badge tone={row.outcome === "failed" ? "strong" : "quiet"}>
                        {row.outcome === "failed" ? "Failed" : "Skipped"}
                      </Badge>
                    </TCell>
                    <TCell>{row.reasons.join(" ")}</TCell>
                  </TRow>
                ))}
              </TBody>
            </Table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function ReportTotal({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-hairline bg-canvas-parchment px-md py-sm">
      <dt className="text-caption text-ink-muted-80">{label}</dt>
      <dd className="mt-xxs font-display text-display-md tabular-nums text-ink">{value}</dd>
    </div>
  );
}
