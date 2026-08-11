import type { Metadata } from "next";

import { Suspense } from "react";
import Link from "next/link";

import { Badge, ButtonLink, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { countClientsByState, parseClientFilter, type ClientFilter } from "@/lib/clients/queries";

import { ClientSearch } from "./client-search";
import { ClientsTable, ClientsTableSkeleton, clientsHref } from "./clients-table";

export const metadata: Metadata = {
  title: "Clients",
  description: "Everyone you invoice.",
};


/**
 * The client directory (§4.6).
 *
 * Reading the directory is open to every signed-in role — an accountant needs
 * to see who a document belongs to. Changing it is not: `manage_clients` decides
 * whether the create, import and row actions render, and each Server Action
 * re-checks it regardless.
 */
export const dynamic = "force-dynamic";

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

interface FilterChip {
  filter: ClientFilter;
  label: string;
  count: number;
}

export default async function ClientsPage({ searchParams }: PageProps<"/clients">) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const canManage = can(user, "manage_clients");

  const search = firstParam(params.q).slice(0, 120);
  const filter = parseClientFilter(firstParam(params.filter));
  const page = Math.max(Number.parseInt(firstParam(params.page), 10) || 1, 1);

  const counts = await countClientsByState();

  const chips: FilterChip[] = [
    { filter: "active", label: "Active", count: counts.active },
    { filter: "archived", label: "Archived", count: counts.archived },
    { filter: "all", label: "All", count: counts.all },
  ];

  return (
    <>
      <PageHeader
        title="Clients"
        subtitle="Every business you invoice, with the documents raised against them."
        action={
          canManage ? (
            <>
              <ButtonLink href="/clients/import" variant="secondary">
                Import CSV
              </ButtonLink>
              <ButtonLink href="/clients/new">New client</ButtonLink>
            </>
          ) : null
        }
      />

      <div className="mb-md flex flex-col gap-sm lg:flex-row lg:items-center lg:justify-between">
        <ClientSearch value={search} filter={filter} />

        <nav aria-label="Filter clients" className="flex flex-wrap items-center gap-xs">
          {chips.map((chip) => {
            const selected = chip.filter === filter;
            return (
              <Link
                key={chip.filter}
                href={clientsHref({ search, filter: chip.filter })}
                aria-current={selected ? "page" : undefined}
                className="rounded-pill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                <Badge tone={selected ? "accent" : "neutral"}>
                  {chip.label}
                  <span className={selected ? undefined : "text-ink-muted-48"}>{chip.count}</span>
                </Badge>
              </Link>
            );
          })}
        </nav>
      </div>

      <Suspense key={`${search}|${filter}|${page}`} fallback={<ClientsTableSkeleton />}>
        <ClientsTable
          search={search}
          filter={filter}
          page={page}
          canManage={canManage}
          directoryTotal={counts.all}
        />
      </Suspense>
    </>
  );
}
