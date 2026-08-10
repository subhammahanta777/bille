"use client";

import { useActionState } from "react";

import { Button, Card, CardHeader, Checkbox, Input, Select } from "@/components/ui";
import {
  createRecurringInvoiceAction,
  type RecurringFormState,
} from "@/lib/recurring/actions";

const initialState: RecurringFormState = { status: "idle" };

export function RecurringForm({
  clients,
  products,
  today,
}: {
  clients: { id: string; label: string }[];
  products: { id: string; label: string }[];
  today: string;
}) {
  const [state, action, pending] = useActionState(createRecurringInvoiceAction, initialState);

  return (
    <form action={action} className="flex flex-col gap-lg">
      <Card>
        <CardHeader
          title="Schedule"
          description="Choose the client, catalogue item, and when the first draft should be generated."
        />
        <div className="mt-md grid grid-cols-1 gap-md sm:grid-cols-2">
          {state.message ? <p role="alert" className="sm:col-span-2 text-body text-ink">! {state.message}</p> : null}
          <Input name="name" label="Definition name" required placeholder="Monthly support" />
          <Select
            name="clientId"
            label="Client"
            required
            placeholder="Choose a client"
            options={clients.map((client) => ({ value: client.id, label: client.label }))}
          />
          <Select
            name="productId"
            label="Product"
            required
            placeholder="Choose a product"
            options={products.map((product) => ({ value: product.id, label: product.label }))}
          />
          <Input name="quantity" type="number" min="0.000001" step="0.000001" defaultValue="1" label="Quantity" required />
          <Select
            name="interval"
            label="Interval"
            defaultValue="monthly"
            options={[
              { value: "weekly", label: "Weekly" },
              { value: "monthly", label: "Monthly" },
              { value: "quarterly", label: "Quarterly" },
              { value: "yearly", label: "Yearly" },
            ]}
          />
          <Input name="intervalCount" type="number" min="1" max="100" defaultValue="1" label="Every" required />
          <Input name="startDate" type="date" defaultValue={today} label="First invoice date" required />
          <Input name="dueInDays" type="number" min="0" max="365" defaultValue="14" label="Payment terms (days)" required />
          <Checkbox
            name="autoSend"
            label="Issue and email generated invoices automatically"
            hint="Leave off to generate drafts for review."
            containerClassName="sm:col-span-2"
          />
        </div>
      </Card>
      <div><Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create recurring invoice"}</Button></div>
    </form>
  );
}
