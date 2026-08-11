"use client";

import * as React from "react";
import { useActionState } from "react";

import { Card, CardHeader, Checkbox, Input, Textarea } from "@/components/ui";
import { savePaymentSettingsAction } from "@/lib/settings/actions";
import { SaveRow, SettingsBanner } from "@/lib/settings/form-feedback";
import {
  PAYMENT_METHOD_FLAGS,
  PAYMENT_METHOD_LABELS,
  paymentBlock,
  paymentConfigurationWarnings,
  type PaymentMethodFlag,
} from "@/lib/settings/print";
import { emptySettingsState } from "@/lib/settings/schema";

/**
 * Payment options (§5 — "configuration of bank account details and supported
 * payment methods (for example card payments and PayPal), so that payment
 * instructions can be embedded on invoices").
 *
 * **This screen never asks for a credential.** §5 is explicit that "where
 * sensitive financial credentials are involved, the user must enter these
 * themselves", so what Finvoyce stores is the *instructions a client needs in order
 * to pay* — an account number that is already printed on every invoice, a PayPal
 * address, a sentence about the card link. Gateway secrets, API keys and card
 * numbers belong in the provider's own dashboard and there is deliberately
 * nowhere here to type one.
 *
 * The preview panel is the same pure `paymentBlock()` the document renderer
 * consumes, so what is shown is what a client will read.
 */

export type PaymentTextField =
  | "bankAccountName"
  | "bankName"
  | "bankAccountNumber"
  | "bankSortCode"
  | "bankIban"
  | "bankBic"
  | "bankAddress"
  | "paypalEmail"
  | "cardPaymentInstructions"
  | "paymentInstructions";

export interface PaymentsFormProps {
  values: Record<PaymentTextField, string>;
  flags: Record<PaymentMethodFlag, boolean>;
  canEdit: boolean;
}

const METHOD_HINTS: Record<PaymentMethodFlag, string> = {
  acceptsBankTransfer: "Prints the account details below on the document.",
  acceptsCard: "Prints your card instructions — Finvoyce never handles the card itself.",
  acceptsPaypal: "Prints the PayPal address you give below.",
  acceptsCash: "Prints “cash accepted” with no further detail.",
  acceptsCheque: "Prints “cheque accepted”; say who to make it payable to below.",
};

export function PaymentsForm({ values, flags, canEdit }: PaymentsFormProps) {
  const [state, action, pending] = useActionState(savePaymentSettingsAction, emptySettingsState);
  const [text, setText] = React.useState(values);
  const [methods, setMethods] = React.useState(flags);
  const errors = state.fieldErrors ?? {};

  const setField =
    (name: PaymentTextField) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const next = event.target.value;
      setText((current) => ({ ...current, [name]: next }));
    };

  const toggle = (name: PaymentMethodFlag) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.checked;
    setMethods((current) => ({ ...current, [name]: next }));
  };

  const draft = { ...text, ...methods };
  const warnings = paymentConfigurationWarnings(draft);

  return (
    <div className="grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <form action={action} className="flex flex-col gap-lg">
        <Card>
          <CardHeader
            title="How clients can pay"
            description="Switch on the methods you actually accept — each one adds its own block to the document."
          />

          <div className="mt-md flex flex-col gap-md">
            <SettingsBanner state={state} />

            <fieldset disabled={!canEdit || pending} className="flex flex-col gap-sm">
              <legend className="sr-only">Accepted payment methods</legend>
              {PAYMENT_METHOD_FLAGS.map((flag) => (
                <Checkbox
                  key={flag}
                  name={flag}
                  label={PAYMENT_METHOD_LABELS[flag]}
                  hint={METHOD_HINTS[flag]}
                  checked={methods[flag]}
                  onChange={toggle(flag)}
                />
              ))}
            </fieldset>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Bank account"
            description="Printed on the document when bank transfer is switched on."
          />

          <fieldset
            disabled={!canEdit || pending}
            className="mt-md grid grid-cols-1 gap-md sm:grid-cols-2"
          >
            <Input
              name="bankAccountName"
              label="Account name"
              value={text.bankAccountName}
              onChange={setField("bankAccountName")}
            />
            <Input
              name="bankName"
              label="Bank"
              value={text.bankName}
              onChange={setField("bankName")}
            />
            <Input
              name="bankAccountNumber"
              label="Account number"
              value={text.bankAccountNumber}
              onChange={setField("bankAccountNumber")}
            />
            <Input
              name="bankSortCode"
              label="Sort code"
              value={text.bankSortCode}
              onChange={setField("bankSortCode")}
            />
            <Input
              name="bankIban"
              label="IBAN"
              value={text.bankIban}
              onChange={setField("bankIban")}
            />
            <Input
              name="bankBic"
              label="BIC / SWIFT"
              value={text.bankBic}
              onChange={setField("bankBic")}
            />
            <Input
              name="bankAddress"
              label="Bank address"
              hint="Some international transfers ask for it."
              containerClassName="sm:col-span-2"
              value={text.bankAddress}
              onChange={setField("bankAddress")}
            />
          </fieldset>
        </Card>

        <Card>
          <CardHeader
            title="Card and PayPal"
            description="What a client should do to pay you that way."
          />

          <fieldset disabled={!canEdit || pending} className="mt-md flex flex-col gap-md">
            <Input
              name="paypalEmail"
              label="PayPal address"
              type="email"
              value={text.paypalEmail}
              onChange={setField("paypalEmail")}
              error={errors.paypalEmail}
              hint="The email address on your PayPal account. Not a password or API key."
            />
            <Textarea
              name="cardPaymentInstructions"
              label="Card payment instructions"
              rows={3}
              value={text.cardPaymentInstructions}
              onChange={setField("cardPaymentInstructions")}
              hint="For example the payment link your provider gives you, or “we will send a payment link on request”."
            />
          </fieldset>

          <p className="mt-md max-w-[62ch] rounded-sm border border-hairline bg-canvas-parchment px-sm py-xs text-caption text-ink-muted-80">
            Finvoyce stores instructions, never credentials. There is no field here for a card
            number, a gateway secret or an API key, and there never will be — those stay in your
            provider&rsquo;s own dashboard, which is the only place that should hold them.
          </p>
        </Card>

        <Card>
          <CardHeader
            title="Payment instructions"
            description="Free text printed under the totals on every document."
          />

          <fieldset disabled={!canEdit || pending} className="mt-md">
            <Textarea
              name="paymentInstructions"
              label="Instructions"
              rows={4}
              value={text.paymentInstructions}
              onChange={setField("paymentInstructions")}
              hint="Payment terms, a reference to quote, or anything a client needs in order to pay. A document can override this."
            />
          </fieldset>

          <div className="mt-md">
            <SaveRow
              canEdit={canEdit}
              pending={pending}
              label="Save payment options"
              deniedMessage="Only the owner can change payment settings."
            />
          </div>
        </Card>
      </form>

      <div className="flex h-fit flex-col gap-lg lg:sticky lg:top-[68px]">
        <PaymentPreview draft={draft} />
        {warnings.length > 0 ? (
          <Card>
            <CardHeader title="Worth checking" />
            <ul className="mt-sm flex flex-col gap-xs">
              {warnings.map((warning) => (
                <li key={warning} className="text-caption text-ink-muted-80">
                  {warning}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function PaymentPreview({ draft }: { draft: Record<string, string | boolean> }) {
  const block = paymentBlock(draft);

  return (
    <Card tone="parchment">
      <CardHeader title="On your documents" description="The payment section, as a client sees it." />

      {block.isEmpty ? (
        <p className="mt-md text-body text-ink-muted-80">
          Nothing is configured, so documents will not say how to pay.
        </p>
      ) : (
        <div className="mt-md flex flex-col gap-sm">
          {block.methods.length > 0 ? (
            <p className="text-body text-ink">
              <span className="text-caption text-ink-muted-48">Accepted: </span>
              {block.methods.join(" · ")}
            </p>
          ) : null}

          {block.bank.length > 0 ? (
            <dl className="flex flex-col gap-xxs border-t border-hairline pt-sm">
              {block.bank.map((row) => (
                <div key={row.label} className="flex justify-between gap-sm">
                  <dt className="text-caption text-ink-muted-48">{row.label}</dt>
                  <dd className="text-caption-strong text-ink tabular-nums">{row.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          {block.paypalEmail ? (
            <p className="text-body text-ink">
              <span className="text-caption text-ink-muted-48">PayPal: </span>
              {block.paypalEmail}
            </p>
          ) : null}

          {block.cardInstructions ? (
            <p className="whitespace-pre-line text-body text-ink-muted-80">
              {block.cardInstructions}
            </p>
          ) : null}

          {block.instructions ? (
            <p className="whitespace-pre-line border-t border-hairline pt-sm text-body text-ink-muted-80">
              {block.instructions}
            </p>
          ) : null}
        </div>
      )}
    </Card>
  );
}
