import { notFound } from "next/navigation";

import { PageHeader, TextLink } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { updateClientAction } from "@/lib/clients/actions";
import { getClientById } from "@/lib/clients/queries";
import { clientFormValuesFromClient, clientIdSchema } from "@/lib/clients/schema";

import { ClientForm } from "../../client-form";
import { NotAllowed } from "../../not-allowed";

export const dynamic = "force-dynamic";

export default async function EditClientPage({ params }: PageProps<"/clients/[clientId]/edit">) {
  const [user, { clientId }] = await Promise.all([requireUser(), params]);

  const id = clientIdSchema.safeParse(clientId);
  if (!id.success) notFound();

  const client = await getClientById(id.data);
  if (!client) notFound();

  if (!can(user, "manage_clients")) {
    return (
      <>
        <PageHeader
          title={client.companyName}
          eyebrow={<TextLink href={`/clients/${client.id}`}>Back to client</TextLink>}
        />
        <NotAllowed description="Your account can view clients but not change them." />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={client.companyName}
        subtitle="Changes apply to new documents. Documents already issued keep the details they were raised with."
        eyebrow={
          <span className="flex flex-wrap items-center gap-xs">
            <TextLink href="/clients">Clients</TextLink>
            <span aria-hidden="true">/</span>
            <TextLink href={`/clients/${client.id}`}>{client.companyName}</TextLink>
          </span>
        }
      />

      {/* Binding the id server-side means the form cannot be re-pointed at
          another record by editing a hidden input. */}
      <ClientForm
        action={updateClientAction.bind(null, client.id)}
        defaultValues={clientFormValuesFromClient(client)}
        submitLabel="Save changes"
        pendingLabel="Saving…"
        cancelHref={`/clients/${client.id}`}
      />
    </>
  );
}
