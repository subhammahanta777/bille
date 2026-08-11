import type { Metadata } from "next";

import { PageHeader, TextLink } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { createClientAction } from "@/lib/clients/actions";

import { ClientForm } from "../client-form";
import { NotAllowed } from "../not-allowed";

export const metadata: Metadata = {
  title: "New client",
  description: "Add a client to invoice.",
};


/**
 * Create a client (§4.6 — "The application should allow creating clients
 * individually").
 *
 * The permission is checked here so a role without it gets an explanation
 * rather than an error boundary; `createClientAction` checks it again before
 * writing, which is the check that actually matters.
 */
export const dynamic = "force-dynamic";

export default async function NewClientPage() {
  const user = await requireUser();

  if (!can(user, "manage_clients")) {
    return (
      <>
        <PageHeader title="New client" eyebrow={<TextLink href="/clients">Clients</TextLink>} />
        <NotAllowed description="Your account cannot change the client directory. Ask the account owner if you need to add clients." />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="New client"
        subtitle="Saved details are reused on every document raised for this client."
        eyebrow={<TextLink href="/clients">Clients</TextLink>}
      />

      <ClientForm
        action={createClientAction}
        submitLabel="Save client"
        pendingLabel="Saving…"
        cancelHref="/clients"
      />
    </>
  );
}
