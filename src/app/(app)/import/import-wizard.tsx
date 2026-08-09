"use client";

import { useMemo, useRef, useState, useTransition, type ReactNode } from "react";

import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardHeader,
  Input,
  Select,
  StatusPill,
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
import { DOCUMENT_STATUS_LABELS, statusPillFor, type DocumentStatus } from "@/lib/documents/types";
import { commitMigrationAction, previewMigrationAction } from "@/lib/migration/actions";
import { DELIMITERS, DELIMITER_LABELS, readTable, detectDelimiter, type CsvTable } from "@/lib/migration/csv";
import {
  DATASET_DESCRIPTIONS,
  DATASET_LABELS,
  fieldsFor,
  guessMapping,
  missingRequiredFields,
  type ColumnMapping,
  type MigrationDataset,
} from "@/lib/migration/fields";
import { DATE_ORDERS, DATE_ORDER_LABELS, type DateOrder } from "@/lib/migration/parse";

/**
 * The migration wizard: map columns for the client directory and/or the
 * document history, review a server-computed dry run, then commit.
 *
 * Two round trips by design (§8 — "a DRY-RUN preview … before anything is
 * written"): `previewMigrationAction` matches against the real database and
 * writes nothing; `commitMigrationAction` re-matches the same way, inside one
 * transaction, and actually writes. The plan shown here is never trusted as
 * the thing that gets written — the server rebuilds it both times.
 */

type PreviewResult = Awaited<ReturnType<typeof previewMigrationAction>>;
type MigrationPlanData = Extract<PreviewResult, { ok: true }>["data"];
type CommitResult = Awaited<ReturnType<typeof commitMigrationAction>>;
type MigrationReportData = Extract<CommitResult, { ok: true }>["data"];
type ClientPlanRow = MigrationPlanData["clients"][number];
type DocumentPlanRow = MigrationPlanData["documents"][number];

const PREVIEW_ROWS = 25;

interface DatasetState {
  csv: string;
  fileName: string | null;
  delimiter: string;
  mapping: ColumnMapping;
}

const EMPTY_DATASET: DatasetState = { csv: "", fileName: null, delimiter: ",", mapping: {} };

export function ImportWizard({ defaultCurrency }: { defaultCurrency: string }) {
  const [clientsState, setClientsState] = useState<DatasetState>(EMPTY_DATASET);
  const [documentsState, setDocumentsState] = useState<DatasetState>(EMPTY_DATASET);
  const [dateOrder, setDateOrder] = useState<DateOrder>("dmy");
  const [currency, setCurrency] = useState(defaultCurrency);

  const [plan, setPlan] = useState<MigrationPlanData | null>(null);
  const [report, setReport] = useState<MigrationReportData | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [previewPending, startPreview] = useTransition();
  const [commitPending, startCommit] = useTransition();

  const clientsTable = useMemo(
    () => (clientsState.csv.trim() === "" ? null : readTable(clientsState.csv, clientsState.delimiter)),
    [clientsState.csv, clientsState.delimiter],
  );
  const documentsTable = useMemo(
    () =>
      documentsState.csv.trim() === "" ? null : readTable(documentsState.csv, documentsState.delimiter),
    [documentsState.csv, documentsState.delimiter],
  );

  const hasFile = clientsState.csv.trim() !== "" || documentsState.csv.trim() !== "";
  const clientsMissing = clientsTable ? missingRequiredFields("clients", clientsState.mapping) : [];
  const documentsMissing = documentsTable ? missingRequiredFields("documents", documentsState.mapping) : [];
  const readyToPreview =
    hasFile && clientsMissing.length === 0 && documentsMissing.length === 0 && /^[A-Za-z]{3}$/.test(currency);

  const buildPayload = () => ({
    clients:
      clientsState.csv.trim() === ""
        ? null
        : { csv: clientsState.csv, delimiter: clientsState.delimiter, mapping: clientsState.mapping },
    documents:
      documentsState.csv.trim() === ""
        ? null
        : { csv: documentsState.csv, delimiter: documentsState.delimiter, mapping: documentsState.mapping },
    options: { dateOrder, defaultCurrency: currency.toUpperCase() },
  });

  const runPreview = () => {
    setPreviewError(null);
    startPreview(async () => {
      const result = await previewMigrationAction(buildPayload());
      if (result.ok) setPlan(result.data);
      else setPreviewError(result.message);
    });
  };

  const runCommit = () => {
    setCommitError(null);
    startCommit(async () => {
      const result = await commitMigrationAction(buildPayload());
      if (result.ok) setReport(result.data);
      else setCommitError(result.message);
    });
  };

  const reset = () => {
    setClientsState(EMPTY_DATASET);
    setDocumentsState(EMPTY_DATASET);
    setPlan(null);
    setReport(null);
    setPreviewError(null);
    setCommitError(null);
  };

  /* ---------------------------------------------------------------- report */

  if (report) {
    return <ReportView report={report} onReset={reset} />;
  }

  /* ---------------------------------------------------------------- preview */

  if (plan) {
    return (
      <PlanView
        plan={plan}
        pending={commitPending}
        error={commitError}
        onBack={() => setPlan(null)}
        onCommit={runCommit}
      />
    );
  }

  /* ------------------------------------------------------------------ upload */

  return (
    <div className="flex flex-col gap-md">
      <DatasetCard
        dataset="clients"
        state={clientsState}
        table={clientsTable}
        onChange={setClientsState}
      />
      <DatasetCard
        dataset="documents"
        state={documentsState}
        table={documentsTable}
        onChange={setDocumentsState}
      />

      <Card padding="md">
        <CardHeader
          title="Options"
          description="Applied while reading both files."
        />
        <div className="mt-md grid grid-cols-1 gap-sm sm:grid-cols-2">
          <Select
            label="Date order"
            value={dateOrder}
            onChange={(event) => setDateOrder(event.target.value as DateOrder)}
            options={DATE_ORDERS.map((value) => ({ value, label: DATE_ORDER_LABELS[value] }))}
            hint="How to read an ambiguous date like 04/09/2026."
          />
          <Input
            label="Default currency"
            value={currency}
            maxLength={3}
            onChange={(event) => setCurrency(event.target.value.toUpperCase())}
            hint="Used for any row that does not state its own currency."
          />
        </div>
      </Card>

      <Card padding="md">
        {previewError ? (
          <p role="alert" className="mb-sm text-caption-strong text-ink">
            <span aria-hidden="true">! </span>
            {previewError}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-sm">
          <Button onClick={runPreview} disabled={!readyToPreview || previewPending}>
            {previewPending ? "Checking…" : "Preview import"}
          </Button>
          {!hasFile ? (
            <span className="text-caption text-ink-muted-80">
              Choose a clients file, a documents file, or both.
            </span>
          ) : clientsMissing.length > 0 || documentsMissing.length > 0 ? (
            <span className="text-caption text-ink-muted-80">
              Match every required column before previewing.
            </span>
          ) : null}
        </div>
      </Card>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Dataset upload + column mapping                                           */
/* -------------------------------------------------------------------------- */

function DatasetCard({
  dataset,
  state,
  table,
  onChange,
}: {
  dataset: MigrationDataset;
  state: DatasetState;
  table: CsvTable | null;
  onChange: (next: DatasetState) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [readError, setReadError] = useState<string | null>(null);

  const load = (text: string, name: string | null) => {
    const delimiter = detectDelimiter(text);
    const parsed = readTable(text, delimiter);
    setReadError(parsed.headers.length === 0 && text.trim() !== "" ? "That file has no header row." : null);
    onChange({ csv: text, fileName: name, delimiter, mapping: guessMapping(dataset, parsed.headers) });
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      load(await file.text(), file.name);
    } catch {
      setReadError("That file could not be read. Save it as UTF-8 CSV and try again.");
    }
  };

  const onDelimiterChange = (delimiter: string) => {
    const parsed = readTable(state.csv, delimiter);
    onChange({ ...state, delimiter, mapping: guessMapping(dataset, parsed.headers) });
  };

  const clear = () => {
    onChange(EMPTY_DATASET);
    setReadError(null);
    if (fileInput.current) fileInput.current.value = "";
  };

  const fields = fieldsFor(dataset);

  return (
    <Card padding="md">
      <CardHeader title={DATASET_LABELS[dataset]} description={DATASET_DESCRIPTIONS[dataset]} />

      <div className="mt-md flex flex-wrap items-center gap-sm">
        <label className={buttonClasses({ variant: "secondary", size: "compact" })}>
          {state.fileName ? "Choose another file" : `Choose ${DATASET_LABELS[dataset].toLowerCase()} CSV`}
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv,text/plain"
            className="sr-only"
            onChange={(event) => void onFile(event.target.files?.[0])}
          />
        </label>

        {state.fileName ? (
          <span className="text-caption text-ink-muted-80">{state.fileName}</span>
        ) : (
          <span className="text-caption text-ink-muted-48">No file chosen</span>
        )}

        {state.csv !== "" ? (
          <TextButton className="text-caption" onClick={clear}>
            Remove
          </TextButton>
        ) : null}
      </div>

      <details className="mt-md">
        <summary className="cursor-pointer text-caption text-primary">Or paste the CSV text instead</summary>
        <Textarea
          containerClassName="mt-sm"
          label="CSV text"
          rows={5}
          value={state.csv}
          spellCheck={false}
          onChange={(event) => load(event.target.value, state.fileName)}
        />
      </details>

      {readError ? (
        <p role="alert" className="mt-sm text-caption-strong text-ink">
          <span aria-hidden="true">! </span>
          {readError}
        </p>
      ) : null}

      {table && table.headers.length > 0 ? (
        <>
          <div className="mt-md flex items-center justify-between gap-sm">
            <h3 className="text-caption-strong text-ink">Match the columns</h3>
            <Select
              aria-label="Column separator"
              className="min-w-[160px]"
              value={state.delimiter}
              onChange={(event) => onDelimiterChange(event.target.value)}
              options={DELIMITERS.map((value) => ({ value, label: DELIMITER_LABELS[value] }))}
            />
          </div>

          <div className="mt-sm grid grid-cols-1 gap-sm md:grid-cols-2 xl:grid-cols-3">
            {fields.map((field) => (
              <Select
                key={field.key}
                label={field.label}
                required={field.required}
                error={
                  field.required && state.mapping[field.key] === undefined ? "Match this to a column." : undefined
                }
                hint={field.hint || undefined}
                value={state.mapping[field.key] === undefined ? "" : String(state.mapping[field.key])}
                onChange={(event) => {
                  const value = event.target.value;
                  const mapping = { ...state.mapping };
                  if (value === "") delete mapping[field.key];
                  else mapping[field.key] = Number(value);
                  onChange({ ...state, mapping });
                }}
              >
                <option value="">Not imported</option>
                {table.headers.map((header, index) => (
                  <option key={`${header}-${index}`} value={index}>
                    {header === "" ? `Column ${index + 1}` : header}
                  </option>
                ))}
              </Select>
            ))}
          </div>

          <p className="mt-sm text-caption text-ink-muted-80">
            {table.rows.length} {table.rows.length === 1 ? "row" : "rows"} found.
          </p>
        </>
      ) : null}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Dry-run preview                                                           */
/* -------------------------------------------------------------------------- */

const CLIENT_ACTION_LABEL: Record<ClientPlanRow["action"], string> = {
  create: "Create",
  update: "Update",
  unchanged: "No change",
  skip: "Skip",
  error: "Error",
};

const DOCUMENT_ACTION_LABEL: Record<DocumentPlanRow["action"], string> = {
  create: "Create",
  skip: "Skip",
  error: "Error",
};

function actionTone(action: string): "strong" | "neutral" | "quiet" {
  if (action === "error") return "strong";
  if (action === "create" || action === "update") return "neutral";
  return "quiet";
}

function PlanView({
  plan,
  pending,
  error,
  onBack,
  onCommit,
}: {
  plan: MigrationPlanData;
  pending: boolean;
  error: string | null;
  onBack: () => void;
  onCommit: () => void;
}) {
  const hasErrors = plan.totals.clients.error > 0 || plan.totals.documents.error > 0;
  const writable = plan.totals.clients.create + plan.totals.clients.update + plan.totals.documents.create;

  return (
    <div className="flex flex-col gap-md">
      <Card padding="md">
        <CardHeader
          title="Dry run"
          description="Nothing has been written yet. This is exactly what running the import will do."
        />
        <div className="mt-md flex flex-wrap gap-xs">
          <Badge tone="neutral">{plan.totals.clients.create} clients to create</Badge>
          <Badge tone="neutral">{plan.totals.clients.update} to update</Badge>
          <Badge tone="quiet">{plan.totals.clients.unchanged} unchanged</Badge>
          <Badge tone="quiet">{plan.totals.clients.skip} skipped</Badge>
          {plan.totals.clients.error > 0 ? (
            <Badge tone="strong">{plan.totals.clients.error} client errors</Badge>
          ) : null}
          <Badge tone="neutral">{plan.totals.documents.create} documents to create</Badge>
          <Badge tone="quiet">{plan.totals.documents.skip} skipped</Badge>
          {plan.totals.documents.error > 0 ? (
            <Badge tone="strong">{plan.totals.documents.error} document errors</Badge>
          ) : null}
        </div>

        {hasErrors ? (
          <p className="mt-sm text-caption text-ink-muted-80">
            Rows with an error will not be written. Go back, fix the file or the mapping, and preview again —
            or run the import now and come back for the rest.
          </p>
        ) : null}
      </Card>

      {plan.clients.length > 0 ? (
        <Card padding="md">
          <CardHeader title="Clients" description={`${plan.clients.length} rows.`} />
          <PlanTable
            className="mt-md"
            columns={["Row", "Company", "Email", "Result", "Detail"]}
            rows={plan.clients.slice(0, PREVIEW_ROWS)}
            renderRow={(row) => (
              <TRow key={row.index}>
                <TCell numeric nowrap>
                  {row.lineNumber}
                </TCell>
                <TCell>{row.companyName || "—"}</TCell>
                <TCell>{row.email ?? "—"}</TCell>
                <TCell nowrap>
                  <Badge tone={actionTone(row.action)}>{CLIENT_ACTION_LABEL[row.action]}</Badge>
                </TCell>
                <TCell className="text-caption text-ink-muted-80">
                  {row.action === "error"
                    ? row.errors.join(" ")
                    : row.action === "update"
                      ? row.changes.join(", ")
                      : (row.warnings[0] ?? "")}
                </TCell>
              </TRow>
            )}
          />
          {plan.clients.length > PREVIEW_ROWS ? (
            <TruncationNote total={plan.clients.length} />
          ) : null}
        </Card>
      ) : null}

      {plan.documents.length > 0 ? (
        <Card padding="md">
          <CardHeader title="Documents" description={`${plan.documents.length} rows.`} />
          <PlanTable
            className="mt-md"
            columns={["Row", "Number", "Client", "Total", "Status", "Result", "Detail"]}
            rows={plan.documents.slice(0, PREVIEW_ROWS)}
            renderRow={(row) => (
              <TRow key={row.index}>
                <TCell numeric nowrap>
                  {row.lineNumber}
                </TCell>
                <TCell nowrap>{row.number || "—"}</TCell>
                <TCell>{row.clientDisplayName || "—"}</TCell>
                <TCell numeric nowrap className="tabular-nums">
                  {row.total || "—"}
                </TCell>
                <TCell nowrap>
                  {row.status ? (
                    <StatusPill
                      status={statusPillFor(row.status as DocumentStatus)}
                      label={DOCUMENT_STATUS_LABELS[row.status as DocumentStatus]}
                    />
                  ) : (
                    "—"
                  )}
                </TCell>
                <TCell nowrap>
                  <Badge tone={actionTone(row.action)}>{DOCUMENT_ACTION_LABEL[row.action]}</Badge>
                </TCell>
                <TCell className="text-caption text-ink-muted-80">
                  {row.action === "error" ? row.errors.join(" ") : (row.warnings[0] ?? "")}
                </TCell>
              </TRow>
            )}
          />
          {plan.documents.length > PREVIEW_ROWS ? (
            <TruncationNote total={plan.documents.length} />
          ) : null}
        </Card>
      ) : null}

      <Card padding="md">
        {error ? (
          <p role="alert" className="mb-sm text-caption-strong text-ink">
            <span aria-hidden="true">! </span>
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-sm">
          <Button onClick={onCommit} disabled={pending || writable === 0}>
            {pending ? "Importing…" : `Run import (${writable} ${writable === 1 ? "row" : "rows"})`}
          </Button>
          <Button variant="secondary" onClick={onBack} disabled={pending}>
            Back to mapping
          </Button>
          {writable === 0 ? (
            <span className="text-caption text-ink-muted-80">Nothing here is ready to write.</span>
          ) : null}
        </div>
      </Card>
    </div>
  );
}

function TruncationNote({ total }: { total: number }) {
  return (
    <p className="border-t border-hairline px-sm py-xs text-caption text-ink-muted-80">
      Showing the first {PREVIEW_ROWS} of {total} rows. Every row runs on import.
    </p>
  );
}

function PlanTable<T>({
  className,
  columns,
  rows,
  renderRow,
}: {
  className?: string;
  columns: string[];
  rows: readonly T[];
  renderRow: (row: T) => ReactNode;
}) {
  return (
    <div className={`overflow-x-auto rounded-lg border border-hairline ${className ?? ""}`}>
      <Table>
        <THead>
          <TRow>
            {columns.map((column) => (
              <TH key={column} nowrap={column !== "Detail"}>
                {column}
              </TH>
            ))}
          </TRow>
        </THead>
        <TBody>{rows.map(renderRow)}</TBody>
      </Table>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Report                                                                     */
/* -------------------------------------------------------------------------- */

function ReportView({ report, onReset }: { report: MigrationReportData; onReset: () => void }) {
  const clientProblems = report.clients.filter((row) => row.outcome === "failed");
  const documentProblems = report.documents.filter((row) => row.outcome === "failed");

  return (
    <div className="flex flex-col gap-md">
      <Card padding="md">
        <CardHeader
          title="Import finished"
          description="Every row was matched and totalled again on the server, inside one transaction, before anything was written."
        />

        <div className="mt-md grid grid-cols-1 gap-sm sm:grid-cols-2">
          <div>
            <h3 className="text-caption-strong text-ink">Clients</h3>
            <dl className="mt-xs grid grid-cols-3 gap-sm">
              <ReportTotal label="Created" value={report.totals.clients.created} />
              <ReportTotal label="Updated" value={report.totals.clients.updated} />
              <ReportTotal label="Failed" value={report.totals.clients.failed} />
            </dl>
          </div>
          <div>
            <h3 className="text-caption-strong text-ink">Documents</h3>
            <dl className="mt-xs grid grid-cols-3 gap-sm">
              <ReportTotal label="Created" value={report.totals.documents.created} />
              <ReportTotal label="Skipped" value={report.totals.documents.skipped} />
              <ReportTotal label="Failed" value={report.totals.documents.failed} />
            </dl>
          </div>
        </div>

        {report.numberingAdvanced.length > 0 ? (
          <p className="mt-md text-caption text-ink-muted-80">
            Numbering continuity: the next document issued will continue from{" "}
            {report.numberingAdvanced
              .map((entry) => `${entry.documentType} #${entry.nextSequenceValue}`)
              .join(", ")}
            .
          </p>
        ) : null}

        <div className="mt-md flex flex-wrap items-center gap-sm">
          <ButtonLink href="/clients">View clients</ButtonLink>
          <ButtonLink href="/documents" variant="secondary">
            View documents
          </ButtonLink>
          <Button variant="secondary" onClick={onReset}>
            Import another file
          </Button>
        </div>
      </Card>

      {clientProblems.length + documentProblems.length > 0 ? (
        <Card padding="md">
          <CardHeader
            title="Rows that need attention"
            description="Fix these and import again — every row already written is matched on its natural key, so it will not be duplicated."
          />
          <div className="mt-md overflow-x-auto rounded-lg border border-hairline">
            <Table>
              <THead>
                <TRow>
                  <TH numeric nowrap>
                    Row
                  </TH>
                  <TH>Reference</TH>
                  <TH>Reason</TH>
                </TRow>
              </THead>
              <TBody>
                {clientProblems.map((row) => (
                  <TRow key={`client-${row.index}`}>
                    <TCell numeric nowrap>
                      {row.lineNumber}
                    </TCell>
                    <TCell>{row.companyName}</TCell>
                    <TCell>{row.message}</TCell>
                  </TRow>
                ))}
                {documentProblems.map((row) => (
                  <TRow key={`document-${row.index}`}>
                    <TCell numeric nowrap>
                      {row.lineNumber}
                    </TCell>
                    <TCell>{row.number}</TCell>
                    <TCell>{row.message}</TCell>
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
    <div className="rounded-lg border border-hairline bg-canvas-parchment px-sm py-xs">
      <dt className="text-caption text-ink-muted-80">{label}</dt>
      <dd className="mt-xxs font-display text-body-strong tabular-nums text-ink">{value}</dd>
    </div>
  );
}
