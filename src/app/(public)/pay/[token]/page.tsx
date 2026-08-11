import { notFound } from "next/navigation";

import { ButtonLink, Card, MoneyText, StatusPill, TextLink } from "@/components/ui";
import { DOCUMENT_STATUS_LABELS, DOCUMENT_TYPE_META, statusPillFor } from "@/lib/documents/types";
import { resolvePublicDocument } from "@/lib/public-links/access";
import { getPublicPaymentOptions } from "@/lib/public-links/payment-options";
import { renderDocumentHtml } from "@/lib/render/render";

import { EstimateResponse } from "./estimate-response";

export const dynamic = "force-dynamic";

/**
 * `/pay/[token]` — the entire public surface (§5): a client with no account
 * opens this, sees exactly the one document its link names, and — depending
 * on what that document is — pays it or answers an estimate.
 *
 * `resolvePublicDocument` is the only gate. It returns `null` for a token
 * that is absent, malformed, tampered, expired, or names a document that does
 * not (or no longer) exist, and this page treats all of those identically:
 * a plain 404, never a reason. See `src/lib/public-links/token.test.ts` for
 * why that gate cannot be bypassed by editing the token.
 */
export default async function PublicDocumentPage({ params }: PageProps<"/pay/[token]">) {
  const { token } = await params;
  const access = await resolvePublicDocument(token);
  if (!access) notFound();

  const { view } = access.model;
  const typeMeta = DOCUMENT_TYPE_META[view.documentType];
  const html = await renderDocumentHtml(access.model);
  const paymentOptions = await getPublicPaymentOptions(access.businessId);

  const billable = typeMeta.billable;
  const owesMoney = billable && view.totals.balanceDue.amount > 0;
  const settled = billable && view.status === "paid";

  return (
    <div className="flex flex-col gap-xl">
      <header className="text-center">
        {view.business.name ? (
          <p className="font-display text-tagline text-ink-muted-80">{view.business.name}</p>
        ) : null}
        <h1 className="mt-xxs font-display text-display-md text-ink">
          {typeMeta.label} {view.number ? `#${view.number}` : ""}
        </h1>
        <div className="mt-xs flex justify-center">
          <StatusPill status={statusPillFor(view.status)} label={DOCUMENT_STATUS_LABELS[view.status]} />
        </div>
      </header>

      {view.documentType === "estimate" ? (
        <EstimateResponse token={token} status={view.status} />
      ) : null}

      {owesMoney ? (
        <Card tone="parchment">
          <p className="text-caption text-ink-muted-80">Balance due</p>
          <MoneyText value={view.totals.balanceDue} emphasis="display" />

          {paymentOptions.paypal.configured && paymentOptions.paypal.email ? (
            <ButtonLink href={`/pay/${token}/paypal`} className="mt-sm" prefetch={false}>
              Pay with PayPal
            </ButtonLink>
          ) : (
            <p className="mt-sm text-caption text-ink-muted-80">
              Online payment is not currently set up for this account. Please pay using the bank
              details or instructions shown below.
            </p>
          )}

          {paymentOptions.card.instructions ? (
            <p className="mt-xs text-caption text-ink-muted-80">
              Card payments: {paymentOptions.card.instructions}
            </p>
          ) : null}
        </Card>
      ) : settled ? (
        <Card tone="parchment">
          <p className="text-body-strong text-ink">Paid in full — thank you.</p>
        </Card>
      ) : null}

      <Card padding="none" tone="canvas" className="overflow-hidden">
        {/* The exact HTML the PDF and email use (§5.1.3) — never a second
            rendering of the same document. `sandbox=""` permits nothing: this
            is our own server-rendered markup with no script in it, and the
            fixed height below avoids needing same-origin access to resize. */}
        <iframe
          title={`${typeMeta.label} ${view.number ?? ""}`}
          srcDoc={html}
          sandbox=""
          className="h-[1400px] w-full border-0 bg-canvas"
        />
      </Card>

      <div className="flex justify-center">
        <ButtonLink href={`/pay/${token}/pdf`} variant="secondary" prefetch={false}>
          Download PDF
        </ButtonLink>
      </div>

      {/*
        The one place the product reaches its highest-intent audience: a
        business that is being invoiced is a business that sends invoices. A
        quiet line, not a banner — it markets to the recipient without getting
        in the way of the invoice they came to pay.
      */}
      <div className="border-t border-hairline pb-xl pt-lg text-center">
        <p className="text-caption text-ink-muted-80">
          This invoice was made with Finvoyce.{" "}
          <TextLink href="/" prefetch={false}>
            Make your own, free →
          </TextLink>
        </p>
      </div>
    </div>
  );
}
