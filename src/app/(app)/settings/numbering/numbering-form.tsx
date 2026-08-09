"use client";

import * as React from "react";
import { useActionState } from "react";

import type { NumberingScheme } from "@/db/schema";
import { Button, Card, CardHeader, Input, Select } from "@/components/ui";
import { DOCUMENT_TYPES, DOCUMENT_TYPE_META, type DocumentType } from "@/lib/documents/types";
import { saveNumberingAction, saveNumberingStartAction } from "@/lib/settings/actions";
import { SaveRow, SettingsBanner } from "@/lib/settings/form-feedback";
import { emptySettingsState } from "@/lib/settings/schema";
import type { NumberingTypeState } from "@/lib/settings/queries";

/**
 * Numbering (§4.2 — "a configurable scheme", §8 — "numbering continuity …
 * without gaps or duplicates").
 *
 * Two separate forms because they are two separate risks. Changing the
 * *scheme* (prefix, padding, format) only ever affects numbers issued from now
 * on — safe to experiment with, so it is one ordinary form. Changing the
 * *starting value* moves where a live counter resumes, which is exactly the
 * operation that can duplicate or skip a number if done carelessly — so each
 * document type gets its own small form with its own inline confirmation,
 * rather than being one field in a bigger save.
 */

export interface NumberingFormProps {
  schemes: Record<DocumentType, NumberingScheme>;
  state: NumberingTypeState[];
  canEdit: boolean;
}

export function NumberingForm({ schemes, state, canEdit }: NumberingFormProps) {
  return (
    <div className="flex flex-col gap-lg">
      <SchemeForm schemes={schemes} canEdit={canEdit} />
      <ContinuityCard state={state} canEdit={canEdit} />
    </div>
  );
}

function SchemeForm({
  schemes,
  canEdit,
}: {
  schemes: Record<DocumentType, NumberingScheme>;
  canEdit: boolean;
}) {
  const [formState, action, pending] = useActionState(saveNumberingAction, emptySettingsState);
  const [draft, setDraft] = React.useState(schemes);
  const errors = formState.fieldErrors ?? {};

  const setField = (type: DocumentType, key: keyof NumberingScheme) => (value: string) => {
    setDraft((current) => ({
      ...current,
      [type]: {
        ...current[type],
        [key]: key === "padding" ? Number(value) || 1 : value,
      },
    }));
  };

  return (
    <Card>
      <CardHeader
        title="Numbering scheme"
        description="One per document type. Tokens: {prefix} {yy} {yyyy} {mm} {seq}."
      />

      <form action={action} className="mt-md flex flex-col gap-md">
        <SettingsBanner state={formState} />

        <fieldset disabled={!canEdit || pending} className="flex flex-col gap-md">
          {DOCUMENT_TYPES.map((type) => {
            const scheme = draft[type];
            return (
              <div
                key={type}
                className="grid grid-cols-1 gap-sm border-b border-hairline pb-md last:border-b-0 last:pb-0 sm:grid-cols-6"
              >
                <div className="self-center sm:col-span-1">
                  <span className="text-caption-strong text-ink">
                    {DOCUMENT_TYPE_META[type].label}
                  </span>
                </div>
                <Input
                  name={`${type}.prefix`}
                  label="Prefix"
                  value={scheme?.prefix ?? ""}
                  onChange={(event) => setField(type, "prefix")(event.target.value)}
                  error={errors[`${type}.prefix`]}
                />
                <Input
                  name={`${type}.padding`}
                  label="Digits"
                  type="number"
                  min={1}
                  max={10}
                  value={scheme?.padding ?? 3}
                  onChange={(event) => setField(type, "padding")(event.target.value)}
                  error={errors[`${type}.padding`]}
                />
                <Select
                  name={`${type}.reset`}
                  label="Resets"
                  value={scheme?.reset ?? "yearly"}
                  onChange={(event) => setField(type, "reset")(event.target.value)}
                  options={[
                    { value: "never", label: "Never" },
                    { value: "yearly", label: "Yearly" },
                    { value: "monthly", label: "Monthly" },
                  ]}
                />
                <Input
                  name={`${type}.format`}
                  label="Format"
                  containerClassName="sm:col-span-2"
                  value={scheme?.format ?? ""}
                  onChange={(event) => setField(type, "format")(event.target.value)}
                  error={errors[`${type}.format`]}
                />
              </div>
            );
          })}
        </fieldset>

        <SaveRow
          canEdit={canEdit}
          pending={pending}
          label="Save numbering scheme"
          deniedMessage="Only the owner can change the numbering scheme."
        />

        <p className="text-caption text-ink-muted-48">
          Changing a scheme never renumbers documents already issued — their numbers are part of
          the record. The next allocation follows the new rule.
        </p>
      </form>
    </Card>
  );
}

function ContinuityCard({ state, canEdit }: { state: NumberingTypeState[]; canEdit: boolean }) {
  return (
    <Card>
      <CardHeader
        title="Continuity"
        description="Where each sequence stands, and — for a migration — the number the next document should carry (§8)."
      />

      <div className="mt-md flex flex-col gap-md">
        {state.map((row) => (
          <StartingValueRow key={row.documentType} row={row} canEdit={canEdit} />
        ))}
      </div>
    </Card>
  );
}

function StartingValueRow({ row, canEdit }: { row: NumberingTypeState; canEdit: boolean }) {
  const [formState, action, pending] = useActionState(saveNumberingStartAction, emptySettingsState);
  const [nextValue, setNextValue] = React.useState(String(row.nextValue));

  return (
    <form
      action={action}
      className="grid grid-cols-1 items-end gap-sm border-b border-hairline pb-md last:border-b-0 last:pb-0 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]"
    >
      <input type="hidden" name="documentType" value={row.documentType} />

      <div>
        <span className="text-caption-strong text-ink">{DOCUMENT_TYPE_META[row.documentType].label}</span>
        <p className="text-caption text-ink-muted-48">
          Next up: <span className="tabular-nums text-ink">{row.nextNumber}</span>
          {" · "}
          {row.issuedCount} issued in this period
          {row.highestIssuedValue !== null ? ` (highest ${row.highestIssuedValue})` : ""}
        </p>
        {formState.message ? (
          <p
            role="status"
            className={`mt-xs text-caption ${formState.status === "error" ? "text-ink" : "text-ink-muted-80"}`}
          >
            {formState.status === "error" ? <span aria-hidden="true">! </span> : null}
            {formState.message}
          </p>
        ) : null}
      </div>

      <Input
        name="nextValue"
        label="Next number should be"
        type="number"
        min={1}
        disabled={!canEdit || pending}
        value={nextValue}
        onChange={(event) => setNextValue(event.target.value)}
        error={formState.fieldErrors?.nextValue}
      />

      {canEdit ? (
        <Button type="submit" variant="secondary" size="compact" disabled={pending} className="h-fit">
          {pending ? "Setting…" : "Set"}
        </Button>
      ) : null}
    </form>
  );
}
