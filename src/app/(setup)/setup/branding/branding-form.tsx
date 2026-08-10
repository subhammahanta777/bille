"use client";

import { useActionState, useState, useTransition } from "react";

import { Button, ButtonLink, Card, Input, Select } from "@/components/ui";
import { uploadBrandAssetAction } from "@/lib/brand/actions";
import { emptyBrandAssetState, type BrandAssetFormState } from "@/lib/brand/schema";
import { PLACEMENTS, PLACEMENT_LABELS } from "@/lib/brand/precedence";
import { setDefaultThemeAction } from "@/lib/settings/actions";
import type { ThemeSummary } from "@/lib/settings/queries";

function LogoUpload() {
  const [state, formAction, pending] = useActionState<BrandAssetFormState, FormData>(
    uploadBrandAssetAction,
    emptyBrandAssetState,
  );
  // The submit button used to be live with an empty file input, so pressing it
  // sent a request that could only ever come back as a field error. Tracking
  // the selection is what lets the control say "pick a file first" by being
  // unavailable, rather than by failing after a round trip.
  const [fileName, setFileName] = useState<string | null>(null);

  return (
    <form action={formAction} className="flex flex-col gap-sm" noValidate>
      {state.status !== "idle" && state.message ? (
        <p
          role="status"
          className="rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
        >
          {state.status === "error" ? <span aria-hidden="true">! </span> : null}
          {state.message}
        </p>
      ) : null}
      <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
        <Input name="name" label="Logo name" placeholder="Primary logo" error={state.fieldErrors?.name} />
        <Select
          name="placement"
          label="Placement"
          defaultValue="header_left"
          options={PLACEMENTS.map((value) => ({ value, label: PLACEMENT_LABELS[value] }))}
          error={state.fieldErrors?.placement}
        />
      </div>
      <label className="flex flex-col gap-xxs text-caption text-ink-muted-80">
        Logo file (PNG, JPG or SVG)
        <input
          type="file"
          name="file"
          accept="image/png,image/jpeg,image/svg+xml"
          onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)}
          className="text-body text-ink file:mr-sm file:rounded-pill file:border-0 file:bg-ink file:px-sm file:py-xxs file:text-caption-strong file:text-on-dark"
        />
      </label>
      {state.fieldErrors?.file ? (
        <p className="text-caption-strong text-ink">
          <span aria-hidden="true">! </span>
          {state.fieldErrors.file}
        </p>
      ) : null}
      <Button type="submit" size="compact" disabled={pending || fileName === null} className="self-start">
        {pending ? "Uploading…" : "Upload logo"}
      </Button>
    </form>
  );
}

function ThemePicker({ themes }: { themes: ThemeSummary[] }) {
  const [pending, startTransition] = useTransition();
  const [appliedId, setAppliedId] = useState<string | null>(
    themes.find((theme) => theme.isDefault)?.id ?? null,
  );

  if (themes.length === 0) {
    return <p className="text-caption text-ink-muted-80">No themes are available yet.</p>;
  }

  return (
    <ul className="flex flex-col gap-xs">
      {themes.map((theme) => {
        const isApplied = appliedId === theme.id;
        return (
          <li key={theme.id}>
            <Card
              padding="sm"
              className="flex items-center justify-between gap-md"
              tone={isApplied ? "parchment" : "canvas"}
            >
              <div className="min-w-0">
                <p className="text-body-strong text-ink">{theme.name}</p>
                {theme.description ? (
                  <p className="truncate text-caption text-ink-muted-80">{theme.description}</p>
                ) : null}
              </div>
              <Button
                type="button"
                variant="secondary"
                size="compact"
                disabled={pending || isApplied}
                onClick={() =>
                  startTransition(async () => {
                    await setDefaultThemeAction(theme.id);
                    setAppliedId(theme.id);
                  })
                }
              >
                {isApplied ? "In use" : "Use this theme"}
              </Button>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}

export function BrandingForm({ themes }: { themes: ThemeSummary[] }) {
  return (
    <div className="flex flex-col gap-lg">
      <section className="flex flex-col gap-sm">
        <h3 className="text-caption-strong text-ink">Logo</h3>
        <LogoUpload />
      </section>

      <section className="flex flex-col gap-sm">
        <h3 className="text-caption-strong text-ink">Theme</h3>
        <ThemePicker themes={themes} />
      </section>

      <div className="flex justify-end">
        <ButtonLink href="/setup/done">Continue</ButtonLink>
      </div>
    </div>
  );
}
