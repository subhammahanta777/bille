import Link from "next/link";

import {
  Badge,
  ButtonLink,
  EmptyState,
  MoneyText,
  PageHeader,
  StatusPill,
  TBody,
  TCell,
  TFoot,
  TH,
  THead,
  TRow,
  Table,
  TextLink,
} from "@/components/ui";
import { currentUserCan } from "@/lib/auth";
import {
  UNISSUED_STATUSES,
  countDocumentsByFilter,
  listDocuments,
  syncOverdueStatuses,
} from "@/lib/documents/queries";
import {
  filtersForTypes,
  parseDocumentFilter,
  DOCUMENT_FILTER_LABELS,
  DOCUMENT_STATUS_LABELS,
  DOCUMENT_TYPE_META,
  formatDate,
  statusPillFor,
  type DocumentFilter,
  type DocumentType,
} from "@/lib/documents/types";

import { DocumentSearch } from "./document-search";

/**
 * The list view behind `/invoices`, `/estimates` and `/documents`.
 *
 * One component for all three because §4.2 and §4.4 describe the same surface —
 * "number, client, issue and due dates, status, and amount, with filters … plus
 * a time-period filter" and "aggregate totals (total invoiced, total unpaid) at
 * the bottom" — differing only in which document types are in scope. Three
 * copies would be three places for the aggregate row to drift.
 *
 * Data-dense dialect of the design system: the type ladder, hairlines, single
 * accent and radius grammar are kept; the marketing spacing is not. Every amount
 * renders through `MoneyText` from a `Money`, never from a formatted number.
 */

export interface DocumentListViewProps {
  /** Route this list lives at, e.g. "/invoices". Used for every link it builds. */
  basePath: string;
  title: string;
  subtitle: string;
  /** Types in scope. Omit for every type (the `/documents` view). */
  types?: readonly DocumentType[];
  /** Type a "new …" button creates. Omitted for the all-documents view. */
  createType?: DocumentType;
  searchParams: Record<string, string | string[] | undefined>;
  emptyTitle: string;
  emptyDescription: string;
}

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export function listHref(
  basePath: string,
  options: { search?: string; filter?: DocumentFilter; page?: number },
): string {
  const params = new URLSearchParams();
  if (options.search) params.set("q", options.search);
  if (options.filter && options.filter !== "all") params.set("filter", options.filter);
  if (options.page && options.page > 1) params.set("page", String(options.page));
  const query = params.toString();
  return query === "" ? basePath : `${basePath}?${query}`;
}

export async function DocumentListView({
  basePath,
  title,
  subtitle,
  types,
  createType,
  searchParams,
  emptyTitle,
  emptyDescription,
}: DocumentListViewProps) {
  /*
   * Bring the stored `overdue` flags in line with the calendar before reading.
   * §4.2 says overdue is derived from the due date; the column exists so the
   * list can filter on an index, and this is what keeps the two agreeing on a
   * self-hosted install with no scheduler running.
   */
  await syncOverdueStatuses();

  const search = firstParam(searchParams.q).slice(0, 120);
  const filterParam = firstParam(searchParams.filter);
  // The chips depend on what is being listed: an estimate is never paid,
  // unpaid or overdue, so offering those filters described a lifecycle it does
  // not have and three of the five could only ever return nothing.
  const availableFilters = filtersForTypes(types ?? []);
  const filter = parseDocumentFilter(filterParam, availableFilters);
  const page = Math.max(Number.parseInt(firstParam(searchParams.page), 10) || 1, 1);

  const [canCreate, counts, result] = await Promise.all([
    currentUserCan("create_document"),
    countDocumentsByFilter(types),
    listDocuments({ types, filter, search, page }),
  ]);

  const firstRow = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const lastRow = Math.min(result.page * result.pageSize, result.total);
  const multiCurrency = result.rollups.length > 1;

  return (
    <>
      <PageHeader
        title={title}
        subtitle={subtitle}
        action={
          canCreate && createType ? (
            <ButtonLink href={`/invoices/new?type=${createType}`}>
              New {DOCUMENT_TYPE_META[createType].label.toLowerCase()}
            </ButtonLink>
          ) : null
        }
      />

      <div className="mb-md flex flex-col gap-sm lg:flex-row lg:items-center lg:justify-between">
        <DocumentSearch basePath={basePath} value={search} filter={filter} />

        <nav aria-label="Filter documents" className="flex flex-wrap items-center gap-xs">
          {availableFilters.map((chip) => {
            const selected = chip === filter;
            return (
              <Link
                key={chip}
                href={listHref(basePath, { search, filter: chip })}
                aria-current={selected ? "page" : undefined}
                className="rounded-pill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                <Badge tone={selected ? "accent" : "neutral"}>
                  {DOCUMENT_FILTER_LABELS[chip]}
                  <span className={selected ? undefined : "text-ink-muted-48"}>{counts[chip]}</span>
                </Badge>
              </Link>
            );
          })}
        </nav>
      </div>

      {result.rows.length === 0 ? (
        result.totalUnfiltered === 0 ? (
          <EmptyState
            title={emptyTitle}
            description={emptyDescription}
            action={
              canCreate && createType ? (
                <ButtonLink href={`/invoices/new?type=${createType}`}>
                  Create the first one
                </ButtonLink>
              ) : null
            }
          />
        ) : (
          <EmptyState
            title="Nothing matches these filters"
            description="No document in this section matches the current filter and search. Clear them to see the rest."
            action={<TextLink href={basePath}>Clear filters</TextLink>}
          />
        )
      ) : (
        <div className="rounded-lg border border-hairline">
          <Table
            containerClassName="rounded-lg"
            caption={
              <span className="px-sm">
                {result.total === 1 ? "1 document" : `${result.total} documents`}
              </span>
            }
          >
            <THead>
              <TRow>
                <TH nowrap>Number</TH>
                {types && types.length === 1 ? null : <TH nowrap>Type</TH>}
                <TH>Client</TH>
                <TH nowrap>Issued</TH>
                <TH nowrap>Due</TH>
                <TH nowrap>Status</TH>
                <TH numeric>Amount</TH>
                <TH numeric>Outstanding</TH>
              </TRow>
            </THead>

            <TBody>
              {result.rows.map((row) => (
                <TRow key={row.id}>
                  <TCell rowHeader nowrap>
                    <TextLink href={`/documents/${row.id}`}>
                      {row.number ?? "Draft"}
                    </TextLink>
                    {row.reference ? (
                      <span className="mt-xxs block text-caption text-ink-muted-48">
                        {row.reference}
                      </span>
                    ) : null}
                  </TCell>

                  {types && types.length === 1 ? null : (
                    <TCell nowrap>{DOCUMENT_TYPE_META[row.documentType].label}</TCell>
                  )}

                  <TCell>
                    {row.clientId && row.clientName ? (
                      <TextLink href={`/clients/${row.clientId}`}>{row.clientName}</TextLink>
                    ) : (
                      <span className="text-ink-muted-48">No client yet</span>
                    )}
                  </TCell>

                  <TCell nowrap>{formatDate(row.issueDate)}</TCell>
                  <TCell nowrap>{formatDate(row.dueDate)}</TCell>

                  <TCell nowrap>
                    <StatusPill
                      status={statusPillFor(row.status)}
                      label={DOCUMENT_STATUS_LABELS[row.status]}
                    />
                  </TCell>

                  <TCell numeric>
                    <MoneyText value={row.total} />
                  </TCell>

                  <TCell numeric>
                    {/*
                      A draft, a cancellation and a declined quote are not money
                      anybody owes, so they show a dash rather than their total.
                      This matches the aggregate row, which excludes the same
                      three statuses — a column that disagreed with the footer
                      under it would be worse than no column.
                    */}
                    {UNISSUED_STATUSES.includes(row.status) || row.balance.amount === 0 ? (
                      <span className="text-ink-muted-48">—</span>
                    ) : (
                      <MoneyText value={row.balance} emphasis="strong" />
                    )}
                  </TCell>
                </TRow>
              ))}
            </TBody>

            {/*
              §4.2: "The list should also show aggregate totals (total invoiced,
              total unpaid) at the bottom." These cover every match, not the page
              on screen — a total that changed as you paged would be worse than
              none. One row per currency; the money engine will not add GBP to
              EUR and neither will this.
            */}
            <TFoot>
              {result.rollups.map((rollup) => (
                <TRow key={rollup.currency}>
                  <TCell colSpan={types && types.length === 1 ? 5 : 6} className="text-caption-strong">
                    {multiCurrency ? `Total in ${rollup.currency}` : "Total issued"}
                    <span className="ml-xs text-caption text-ink-muted-80">
                      {rollup.count === 1 ? "1 document" : `${rollup.count} documents`}
                    </span>
                  </TCell>
                  <TCell numeric>
                    <MoneyText value={rollup.issued} emphasis="strong" />
                  </TCell>
                  <TCell numeric>
                    <MoneyText value={rollup.outstanding} emphasis="strong" />
                  </TCell>
                </TRow>
              ))}
            </TFoot>
          </Table>
        </div>
      )}

      {result.pageCount > 1 ? (
        <nav aria-label="Document pages" className="mt-md flex items-center justify-between gap-sm">
          <p className="text-caption text-ink-muted-80">
            Showing {firstRow}–{lastRow} of {result.total}
          </p>
          <div className="flex items-center gap-sm">
            {result.page > 1 ? (
              <ButtonLink
                variant="secondary"
                size="compact"
                href={listHref(basePath, { search, filter, page: result.page - 1 })}
              >
                Previous
              </ButtonLink>
            ) : null}
            {result.page < result.pageCount ? (
              <ButtonLink
                variant="secondary"
                size="compact"
                href={listHref(basePath, { search, filter, page: result.page + 1 })}
              >
                Next
              </ButtonLink>
            ) : null}
          </div>
        </nav>
      ) : null}

      {multiCurrency ? (
        <p className="mt-md text-caption text-ink-muted-48">
          This list contains more than one currency. Totals are reported per currency — Finvoyce
          holds no exchange rates and will not add them together.
        </p>
      ) : null}
    </>
  );
}
