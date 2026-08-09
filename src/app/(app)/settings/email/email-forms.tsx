"use client";

import * as React from "react";
import { useActionState } from "react";

import { Button, Card, CardHeader, Checkbox, Input, Select } from "@/components/ui";
import {
  clearSmtpAction,
  saveSenderIdentityAction,
  saveSmtpAction,
  sendTestEmailAction,
  testSmtpConnectionAction,
} from "@/lib/email/actions";
import { emptyEmailFormState, type EmailFormState } from "@/lib/email/schema";
import type { EmailTemplateName } from "@/lib/email/types";

/**
 * The three forms behind `/settings/email`. Each posts to its own Server
 * Action so a partial failure (a bad SMTP host, say) never loses what was
 * typed into the sender-identity fields sitting next to it.
 */

function Banner({ state }: { state: EmailFormState }) {
  if (!state.message) return null;
  return (
    <div
      role="alert"
      className={`rounded-sm border px-sm py-xs text-caption-strong text-ink ${
        state.status === "error" ? "border-ink" : "border-hairline"
      } bg-canvas-parchment`}
    >
      <p>
        {state.status === "error" ? <span aria-hidden="true">! </span> : null}
        {state.message}
      </p>
      {state.detail ? (
        <p className="mt-xxs whitespace-pre-wrap break-words text-caption text-ink-muted-80">
          {state.detail}
        </p>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* SMTP                                                                       */
/* -------------------------------------------------------------------------- */

export interface SmtpFormProps {
  canEdit: boolean;
  /** SMTP is set by environment variables and cannot be edited from the UI. */
  lockedByEnv: boolean;
  values: {
    host: string;
    port: string;
    secure: boolean;
    username: string;
    allowInvalidCertificate: boolean;
  };
  hasStoredPassword: boolean;
}

export function SmtpForm({ canEdit, lockedByEnv, values, hasStoredPassword }: SmtpFormProps) {
  const [saveState, saveAction, savePending] = useActionState(saveSmtpAction, emptyEmailFormState);
  const [testState, testAction, testPending] = useActionState(
    testSmtpConnectionAction,
    emptyEmailFormState,
  );
  const [clearState, clearAction, clearPending] = useActionState(
    clearSmtpAction,
    emptyEmailFormState,
  );
  const errors = saveState.fieldErrors ?? {};
  const disabled = !canEdit || lockedByEnv;

  return (
    <Card>
      <CardHeader
        title="SMTP server"
        description="The mail server used to send verification, invitation, receipt and reminder email."
      />

      {lockedByEnv ? (
        <p className="mt-md rounded-sm border border-hairline bg-canvas-parchment px-sm py-xs text-caption text-ink-muted-80">
          SMTP is set by environment variables (<code>SMTP_HOST</code> and friends) and takes
          precedence over anything saved here. Change the environment to reconfigure it.
        </p>
      ) : null}

      <form action={saveAction} className="mt-md flex flex-col gap-md">
        <Banner state={saveState} />
        <fieldset disabled={disabled || savePending} className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <Input name="host" label="Host" required defaultValue={values.host} error={errors.host} />
          <Input
            name="port"
            label="Port"
            type="number"
            min={1}
            max={65535}
            required
            defaultValue={values.port}
            error={errors.port}
            hint="465 = implicit TLS. 587 or 25 = STARTTLS."
          />
          <Input name="username" label="Username" defaultValue={values.username} error={errors.username} />
          <Input
            name="password"
            label="Password"
            type="password"
            autoComplete="new-password"
            placeholder={hasStoredPassword ? "Unchanged — leave blank to keep it" : "No password set"}
            error={errors.password}
          />
          <Checkbox
            name="secure"
            label="Use implicit TLS (port 465)"
            defaultChecked={values.secure}
            containerClassName="sm:col-span-2"
          />
          <Checkbox
            name="allowInvalidCertificate"
            label="Accept a self-signed or invalid certificate"
            hint="Only turn this on for a server you control and trust."
            defaultChecked={values.allowInvalidCertificate}
            containerClassName="sm:col-span-2"
          />
        </fieldset>

        {canEdit && !lockedByEnv ? (
          <div className="flex flex-wrap gap-sm">
            <Button type="submit" size="compact" disabled={savePending}>
              {savePending ? "Saving…" : "Save SMTP settings"}
            </Button>
          </div>
        ) : null}
      </form>

      {canEdit && !lockedByEnv ? (
        <div className="mt-md flex flex-col gap-sm border-t border-hairline pt-md">
          <div className="flex flex-wrap items-center gap-sm">
            <form action={testAction}>
              <Button type="submit" variant="secondary" size="compact" disabled={testPending}>
                {testPending ? "Testing…" : "Test connection"}
              </Button>
            </form>
            <form action={clearAction}>
              <Button type="submit" variant="secondary" size="compact" disabled={clearPending}>
                {clearPending ? "Clearing…" : "Clear saved credentials"}
              </Button>
            </form>
          </div>
          <Banner state={testState} />
          <Banner state={clearState} />
        </div>
      ) : null}

      {!canEdit ? (
        <p className="mt-md text-caption text-ink-muted-48">Only the owner can change these details.</p>
      ) : null}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Sender identity                                                            */
/* -------------------------------------------------------------------------- */

export interface SenderIdentityFormProps {
  canEdit: boolean;
  values: {
    senderName: string;
    senderEmail: string;
    replyToEmail: string;
    bccEmail: string;
  };
}

export function SenderIdentityForm({ canEdit, values }: SenderIdentityFormProps) {
  const [state, action, pending] = useActionState(saveSenderIdentityAction, emptyEmailFormState);
  const errors = state.fieldErrors ?? {};

  return (
    <Card>
      <CardHeader
        title="Sender identity"
        description="The From name and address on outgoing mail, an optional reply-to, and a silent BCC."
      />
      <form action={action} className="mt-md flex flex-col gap-md">
        <Banner state={state} />
        <fieldset disabled={!canEdit || pending} className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <Input
            name="senderName"
            label="From name"
            defaultValue={values.senderName}
            error={errors.senderName}
            hint="Falls back to the business name when left blank."
          />
          <Input
            name="senderEmail"
            label="From address"
            type="email"
            defaultValue={values.senderEmail}
            error={errors.senderEmail}
            hint="Falls back to the business contact email when left blank."
          />
          <Input
            name="replyToEmail"
            label="Reply-to address"
            type="email"
            defaultValue={values.replyToEmail}
            error={errors.replyToEmail}
          />
          <Input
            name="bccEmail"
            label="BCC every outgoing message"
            type="email"
            defaultValue={values.bccEmail}
            error={errors.bccEmail}
          />
        </fieldset>

        {canEdit ? (
          <div>
            <Button type="submit" size="compact" disabled={pending}>
              {pending ? "Saving…" : "Save sender identity"}
            </Button>
          </div>
        ) : (
          <p className="text-caption text-ink-muted-48">Only the owner can change these details.</p>
        )}
      </form>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Test email                                                                 */
/* -------------------------------------------------------------------------- */

export interface TestEmailFormProps {
  canEdit: boolean;
  templates: readonly { value: EmailTemplateName; label: string; description: string }[];
  defaultTo: string;
}

export function TestEmailForm({ canEdit, templates, defaultTo }: TestEmailFormProps) {
  const [state, action, pending] = useActionState(sendTestEmailAction, emptyEmailFormState);
  const errors = state.fieldErrors ?? {};

  return (
    <Card>
      <CardHeader
        title="Send a test email"
        description="Renders one template with sample data and delivers it for real — over SMTP if configured, or into the development mailbox otherwise."
      />
      <form action={action} className="mt-md flex flex-col gap-md">
        <Banner state={state} />
        <fieldset disabled={!canEdit || pending} className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <Select name="template" label="Template" error={errors.template} defaultValue={templates[0]?.value}>
            {templates.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
          <Input
            name="to"
            label="Send to"
            type="email"
            required
            defaultValue={defaultTo}
            error={errors.to}
          />
        </fieldset>

        {canEdit ? (
          <div>
            <Button type="submit" size="compact" disabled={pending}>
              {pending ? "Sending…" : "Send test email"}
            </Button>
          </div>
        ) : (
          <p className="text-caption text-ink-muted-48">Only the owner can send a test email.</p>
        )}
      </form>
    </Card>
  );
}
