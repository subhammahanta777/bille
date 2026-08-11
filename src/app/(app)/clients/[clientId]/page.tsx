import type { Metadata } from "next";
import * as React from "react";
import { notFound } from "next/navigation";

import {
  Badge,
  ButtonLink,
  Card,
  CardHeader,
  EmptyState,
  MoneyText,
  PageHeader,
  SectionDivider,
  StatusPill,
  TBody,
  TCell,
  TH,
  THead,
  TRow,
  Table,
  TextLink,
} from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import {
  billingAddressLines,
  documentHref,
  documentStatusView,
  documentTypeLabel,
  formatBusinessDate,
  websiteHref,
} from "@/lib/clients/format";
import {
  getClientById,
  getClientReferences,
  listClientDocuments,
  summariseClientHistory,
} from "@/lib/clients/queries";
import { clientIdSchema } from "@/lib/clients/schema";

import { ClientActions } from "../client-actions";

/**
 * Client detail (§4.6 — "a client detail view should show the history of
 * documents associated with that client").
 *
 * The history is a straight read of the `documents` table by `clientId`. Until
 * an invoice exists it is genuinely empty, and the empty state says so rather
 * than standing in for data.
 */
export const dynamic = "force-dynamic";

/** One label/value pair. `dl` because that is what this data is. */
function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-[2px]">
      <dt className="text-caption text-ink-muted-48">{label}</dt>
      <dd className="text-body text-ink">{children}</dd>
    </div>
  );
}

const NONE = <span className="text-ink-muted-48">Not recorded</span>;

/**
 * Names the client in the tab title.
 *
 * Without this the page inherited the root default — "finvoyce — Make an
 * invoice, free" — so every client, every document and every browser-history
 * entry read as landing-page marketing. `getClientById` is scoped to the
 * caller's business and React dedupes it against the render below, so this
 * costs no extra query.
 */
export async function generateMetadata({
  params,
}: PageProps<"/clients/[clientId]">): Promise<Metadata> {
  const { clientId } = await params;
  const id = clientIdSchema.safeParse(clientId);
  if (!id.success) return { title: "Client" };

  const client = await getClientById(id.data);
  return { title: client?.companyName ?? "Client" };
}

export default async function ClientDetailPage({ params }: PageProps<"/clients/[clientId]">) {
  const [user, { clientId }] = await Promise.all([requireUser(), params]);
  const canManage = can(user, "manage_clients");

  const id = clientIdSchema.safeParse(clientId);
  if (!id.success) notFound();

  const client = await getClientById(id.data);
  if (!client) notFound();

  const [documents, summary, references] = await Promise.all([
    listClientDocuments(client.id),
    summariseClientHistory(client.id),
    getClientReferences(client.id),
  ]);

  const addressLines = billingAddressLines(client);
  const website = client.website ? websiteHref(client.website) : null;

  return (
    <>
      <PageHeader
        title={client.companyName}
        eyebrow={<TextLink href="/clients">Clients</TextLink>}
        subtitle={client.contactPerson ?? undefined}
        action={
          canManage ? (
            <ButtonLink href={`/clients/${client.id}/edit`} variant="secondary">
              Edit client
            </ButtonLink>
          ) : null
        }
      >
        {client.isArchived ? (
          <p className="mt-sm">
            <Badge tone="strong">Archived — hidden from client pickers</Badge>
          </p>
        ) : null}
      </PageHeader>

      <div className="grid grid-cols-1 gap-md lg:grid-cols-3">
        <Card padding="md">
          <CardHeader title="Contact" />
          <CardBodyList>
            <Detail label="Contact person">{client.contactPerson ?? NONE}</Detail>
            <Detail label="Email">
              {client.email ? (
                <TextLink href={`mailto:${client.email}`} external>
                  {client.email}
                </TextLink>
              ) : (
                NONE
              )}
            </Detail>
            <Detail label="Phone">
              {client.phone ? (
                <TextLink href={`tel:${client.phone.replace(/\s+/g, "")}`} external>
                  {client.phone}
                </TextLink>
              ) : (
                NONE
              )}
            </Detail>
            <Detail label="Website">
              {website ? (
                <TextLink href={website} external>
                  {client.website}
                </TextLink>
              ) : (
                (client.website ?? NONE)
              )}
            </Detail>
          </CardBodyList>
        </Card>

        <Card padding="md">
          <CardHeader title="Billing address" />
          <div className="mt-sm">
            {addressLines.length > 0 ? (
              <address className="not-italic text-body text-ink">
                {addressLines.map((line) => (
                  <span key={line} className="block">
                    {line}
                  </span>
                ))}
              </address>
            ) : (
              <p className="text-body text-ink-muted-48">No billing address recorded.</p>
            )}
          </div>
        </Card>

        <Card padding="md">
          <CardHeader title="Tax and defaults" />
          <CardBodyList>
            <Detail label="VAT / tax number">{client.taxNumber ?? NONE}</Detail>
            <Detail label="Registration number">{client.registrationNumber ?? NONE}</Detail>
            <Detail label="Default currency">{client.currency}</Detail>
            <Detail label="Payment terms">
              {client.defaultPaymentTermsDays === null ? (
                <span className="text-ink-muted-48">Account default</span>
              ) : (
                `${client.defaultPaymentTermsDays} days`
              )}
            </Detail>
          </CardBodyList>
        </Card>
      </div>

      {client.notes ? (
        <Card padding="md" className="mt-md">
          <CardHeader title="Notes" description="Internal only — never printed on a document." />
          <div className="mt-sm whitespace-pre-wrap text-body text-ink">{client.notes}</div>
        </Card>
      ) : null}

      {canManage ? (
        <Card padding="md" tone="parchment" className="mt-md">
          <div className="flex flex-col gap-xs">
            <ClientActions
              clientId={client.id}
              companyName={client.companyName}
              isArchived={client.isArchived}
              canDelete={!references.any}
              canManage={canManage}
              layout="detail"
            />
            <p className="text-caption text-ink-muted-80">
              {references.any
                ? "This client has history, so it can be archived but not deleted. Archiving keeps every document intact and removes the client from the pickers."
                : "Nothing references this client yet, so it can still be deleted outright. Once a document exists, archiving is the only option."}
            </p>
          </div>
        </Card>
      ) : null}

      <SectionDivider spacing="lg" />

      <section aria-labelledby="document-history">
        <div className="mb-md flex flex-col gap-xs md:flex-row md:items-end md:justify-between">
          <div>
            <h2 id="document-history" className="font-display text-tagline text-ink">
              Document history
            </h2>
            <p className="mt-xxs text-caption text-ink-muted-80">
              {summary.count === 0
                ? "No documents raised for this client yet."
                : `${summary.count} ${summary.count === 1 ? "document" : "documents"} raised for this client.`}
            </p>
          </div>

          {summary.byCurrency.length > 0 ? (
            <dl className="flex flex-wrap items-end gap-lg">
              {summary.byCurrency.map((totals) => (
                <div key={totals.currency} className="flex flex-col gap-[2px]">
                  <dt className="text-caption text-ink-muted-48">Issued ({totals.currency})</dt>
                  <dd>
                    <MoneyText value={totals.issued} emphasis="strong" />
                    <span className="ml-xs text-caption text-ink-muted-80">
                      <MoneyText value={totals.outstanding} emphasis="muted" className="text-caption" />{" "}
                      outstanding
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>

        {documents.length === 0 ? (
          <EmptyState
            title="No documents yet"
            description="Invoices, estimates and credit notes raised for this client will be listed here."
          />
        ) : (
          <div className="rounded-lg border border-hairline">
            <Table>
              <THead>
                <TRow>
                  <TH>Number</TH>
                  <TH>Type</TH>
                  <TH nowrap>Issued</TH>
                  <TH nowrap>Due</TH>
                  <TH>Status</TH>
                  <TH numeric nowrap>
                    Total
                  </TH>
                </TRow>
              </THead>
              <TBody>
                {documents.map((document) => {
                  const status = documentStatusView(document.status);
                  return (
                    <TRow key={document.id}>
                      <TCell rowHeader nowrap>
                        <TextLink href={documentHref(document.documentType, document.id)}>
                          {document.number ?? "Draft"}
                        </TextLink>
                      </TCell>
                      <TCell nowrap>{documentTypeLabel(document.documentType)}</TCell>
                      <TCell nowrap>{formatBusinessDate(document.issueDate)}</TCell>
                      <TCell nowrap>{formatBusinessDate(document.dueDate)}</TCell>
                      <TCell nowrap>
                        {status.kind === "pill" ? (
                          <StatusPill status={status.status} />
                        ) : (
                          <Badge tone={status.tone}>{status.label}</Badge>
                        )}
                      </TCell>
                      <TCell numeric nowrap>
                        <MoneyText
                          value={{ amount: document.totalAmount, currency: document.currency }}
                        />
                      </TCell>
                    </TRow>
                  );
                })}
              </TBody>
            </Table>
          </div>
        )}
      </section>
    </>
  );
}

/** The stacked label/value body shared by the three summary cards. */
function CardBodyList({ children }: { children: React.ReactNode }) {
  return <dl className="mt-sm flex flex-col gap-sm">{children}</dl>;
}
