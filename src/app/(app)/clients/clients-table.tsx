import {
  Badge,
  EmptyState,
  TBody,
  TCell,
  TH,
  THead,
  TRow,
  Table,
  TextLink,
  ButtonLink,
} from "@/components/ui";
import { CLIENTS_PAGE_SIZE, listClients, type ClientFilter } from "@/lib/clients/queries";

import { ClientActions } from "./client-actions";

/**
 * The directory list itself — company name and contact person, per-client
 * actions, and how much history each client has.
 *
 * A separate async component from the page so the toolbar can render
 * immediately and the query can stream in behind a `<Suspense>` boundary.
 */
export interface ClientsTableProps {
  search: string;
  filter: ClientFilter;
  page: number;
  canManage: boolean;
  /** Total rows in the directory, used to tell "empty" from "no matches". */
  directoryTotal: number;
}

export function clientsHref(options: { search?: string; filter?: ClientFilter; page?: number }) {
  const params = new URLSearchParams();
  if (options.search) params.set("q", options.search);
  if (options.filter && options.filter !== "active") params.set("filter", options.filter);
  if (options.page && options.page > 1) params.set("page", String(options.page));
  const query = params.toString();
  return query === "" ? "/clients" : `/clients?${query}`;
}

export async function ClientsTable({
  search,
  filter,
  page,
  canManage,
  directoryTotal,
}: ClientsTableProps) {
  const offset = (page - 1) * CLIENTS_PAGE_SIZE;
  const { rows, total, limit } = await listClients({ search, filter, offset });

  if (rows.length === 0) {
    if (search.trim() !== "") {
      return (
        <EmptyState
          title="No matching clients"
          description={`Nothing in the directory matches “${search.trim()}”. Try a shorter search, or look in the archive.`}
          action={
            <>
              <ButtonLink href={clientsHref({ filter })} variant="secondary">
                Clear search
              </ButtonLink>
              {filter !== "all" ? (
                <TextLink href={clientsHref({ search, filter: "all" })}>
                  Search archived clients too
                </TextLink>
              ) : null}
            </>
          }
        />
      );
    }

    if (filter === "archived") {
      return (
        <EmptyState
          title="Nothing archived"
          description="Archived clients keep their document history but stay out of the pickers. None have been archived yet."
          action={
            <ButtonLink href={clientsHref({})} variant="secondary">
              Back to active clients
            </ButtonLink>
          }
        />
      );
    }

    return (
      <EmptyState
        title={directoryTotal === 0 ? "No clients yet" : "No active clients"}
        description={
          directoryTotal === 0
            ? "Add your first client, or bring the whole directory over from a CSV export."
            : "Every client in the directory is archived. Restore one, or add a new client."
        }
        action={
          canManage ? (
            <>
              <ButtonLink href="/clients/new">New client</ButtonLink>
              <ButtonLink href="/clients/import" variant="secondary">
                Import from CSV
              </ButtonLink>
            </>
          ) : (
            <ButtonLink href={clientsHref({ filter: "all" })} variant="secondary">
              Show archived clients
            </ButtonLink>
          )
        }
      />
    );
  }

  const from = offset + 1;
  const to = offset + rows.length;
  const hasPrevious = page > 1;
  const hasNext = offset + limit < total;

  return (
    <div className="rounded-lg border border-hairline">
      <Table>
        <THead>
          <TRow>
            <TH>Company</TH>
            <TH>Contact person</TH>
            <TH>Email</TH>
            <TH nowrap>Currency</TH>
            <TH numeric nowrap>
              Documents
            </TH>
            <TH className="text-right">Actions</TH>
          </TRow>
        </THead>

        <TBody>
          {rows.map((client) => (
            <TRow key={client.id}>
              <TCell rowHeader>
                <div className="flex flex-wrap items-center gap-xs">
                  <TextLink href={`/clients/${client.id}`}>{client.companyName}</TextLink>
                  {client.isArchived ? <Badge tone="quiet">Archived</Badge> : null}
                </div>
              </TCell>

              <TCell>
                {client.contactPerson ?? <span className="text-ink-muted-48">—</span>}
              </TCell>

              <TCell>
                {client.email ? (
                  <TextLink href={`mailto:${client.email}`} external>
                    {client.email}
                  </TextLink>
                ) : (
                  <span className="text-ink-muted-48">—</span>
                )}
              </TCell>

              <TCell nowrap>{client.currency}</TCell>

              <TCell numeric nowrap>
                {client.documentCount}
              </TCell>

              <TCell className="text-right">
                <ClientActions
                  clientId={client.id}
                  companyName={client.companyName}
                  isArchived={client.isArchived}
                  canDelete={client.documentCount === 0}
                  canManage={canManage}
                />
              </TCell>
            </TRow>
          ))}
        </TBody>
      </Table>

      <div className="flex flex-wrap items-center justify-between gap-sm border-t border-hairline px-sm py-xs">
        <p className="text-caption text-ink-muted-80">
          Showing {from}–{to} of {total} {total === 1 ? "client" : "clients"}
        </p>

        {hasPrevious || hasNext ? (
          <div className="flex items-center gap-md">
            {hasPrevious ? (
              <TextLink
                href={clientsHref({ search, filter, page: page - 1 })}
                className="text-caption"
              >
                Previous
              </TextLink>
            ) : (
              <span className="text-caption text-ink-muted-48">Previous</span>
            )}
            {hasNext ? (
              <TextLink
                href={clientsHref({ search, filter, page: page + 1 })}
                className="text-caption"
              >
                Next
              </TextLink>
            ) : (
              <span className="text-caption text-ink-muted-48">Next</span>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Row skeleton shown while the query runs. Same metrics as the real table. */
export function ClientsTableSkeleton() {
  return (
    <div
      className="animate-pulse rounded-lg border border-hairline"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Loading clients</span>
      {[0, 1, 2, 3, 4, 5].map((row) => (
        <div
          key={row}
          className="flex items-center gap-md border-b border-hairline px-sm py-[14px] last:border-b-0"
        >
          <div className="h-[17px] w-[24%] rounded-sm bg-canvas-parchment" />
          <div className="h-[17px] w-[18%] rounded-sm bg-canvas-parchment" />
          <div className="h-[17px] w-[26%] rounded-sm bg-canvas-parchment" />
          <div className="ml-auto h-[17px] w-[10%] rounded-sm bg-canvas-parchment" />
        </div>
      ))}
    </div>
  );
}
