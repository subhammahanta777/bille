"use client";

import * as React from "react";
import { useActionState, useRef, useTransition } from "react";

import {
  Button,
  Field,
  Input,
  Select,
  TBody,
  TCell,
  TH,
  THead,
  Table,
  TRow,
  TextButton,
} from "@/components/ui";
import type { LogoPlacement } from "@/db/schema";
import {
  removeBrandAssetAction,
  replaceBrandAssetAction,
  setBrandAssetPlacementAction,
  setDefaultBrandAssetAction,
  uploadBrandAssetAction,
} from "@/lib/brand/actions";
import { brandAssetUrl, PLACEMENTS, PLACEMENT_LABELS } from "@/lib/brand/precedence";
import { emptyBrandAssetState } from "@/lib/brand/schema";
import type { BrandAssetSummary } from "@/lib/settings/queries";

const PLACEMENT_OPTIONS = PLACEMENTS.map((value) => ({ value, label: PLACEMENT_LABELS[value] }));

/**
 * Mirrors `ACCEPT_ATTRIBUTE` in `src/lib/brand/validate.ts`, duplicated rather
 * than imported: that module lazily `import()`s `sharp` for raster dimension
 * reading, and a client component must never pull a native module's import
 * boundary into the browser bundle.
 */
const ACCEPT_ATTRIBUTE = ".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml";

function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

/**
 * Logo upload, placement, replace, set-default and remove (§5.1.1, §5.1.4).
 *
 * Multiple named brand profiles are just multiple rows in this table — a
 * multi-brand business uploads one asset per brand and switches which one a
 * theme or document points at.
 */
export function LogoManager({
  assets,
  canEdit,
}: {
  assets: BrandAssetSummary[];
  canEdit: boolean;
}) {
  return (
    <div className="flex flex-col gap-lg">
      {assets.length === 0 ? (
        <p className="max-w-[64ch] text-body text-ink-muted-80">
          No logo has been uploaded. Documents render with the business name set in{" "}
          settings until one is.
        </p>
      ) : (
        <Table>
          <THead>
            <TRow>
              <TH>Logo</TH>
              <TH>Name</TH>
              <TH>File</TH>
              <TH nowrap>Placement</TH>
              <TH nowrap>Default</TH>
              {canEdit ? <TH /> : null}
            </TRow>
          </THead>
          <TBody>
            {assets.map((asset) => (
              <AssetRow key={asset.id} asset={asset} canEdit={canEdit} />
            ))}
          </TBody>
        </Table>
      )}

      {canEdit ? <UploadForm /> : null}
    </div>
  );
}

function AssetRow({ asset, canEdit }: { asset: BrandAssetSummary; canEdit: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const replaceRef = useRef<HTMLInputElement>(null);

  const run = (task: () => Promise<void>) => {
    setError(null);
    startTransition(async () => {
      try {
        await task();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "That did not work.");
      }
    });
  };

  return (
    <TRow>
      <TCell>
        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated route, not an optimisable static asset */}
        <img
          src={brandAssetUrl(asset.id)}
          alt={`${asset.name} logo`}
          className="h-[32px] w-[32px] rounded-sm border border-hairline object-contain"
        />
      </TCell>
      <TCell rowHeader>{asset.name}</TCell>
      <TCell>
        {asset.originalFilename}
        <span className="ml-xs text-caption text-ink-muted-48">{asset.mimeType}</span>
        <span className="ml-xs text-caption text-ink-muted-48">{formatBytes(asset.byteSize)}</span>
      </TCell>
      <TCell nowrap>
        {canEdit ? (
          <select
            className="rounded-sm border border-hairline bg-canvas px-xs py-xxs text-caption text-ink"
            defaultValue={asset.placement}
            disabled={pending}
            onChange={(event) =>
              run(() => setBrandAssetPlacementAction(asset.id, event.target.value as LogoPlacement))
            }
          >
            {PLACEMENT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : (
          PLACEMENT_LABELS[asset.placement as LogoPlacement] ?? asset.placement
        )}
      </TCell>
      <TCell nowrap>
        {asset.isDefault ? (
          <span className="text-caption-strong text-ink">Default</span>
        ) : canEdit ? (
          <TextButton
            className="text-caption"
            disabled={pending}
            onClick={() => run(() => setDefaultBrandAssetAction(asset.id))}
          >
            Make default
          </TextButton>
        ) : (
          "—"
        )}
      </TCell>
      {canEdit ? (
        <TCell className="text-right">
          <span className="flex flex-col items-end gap-xxs">
            <span className="flex items-center gap-sm">
              <input
                ref={replaceRef}
                type="file"
                accept={ACCEPT_ATTRIBUTE}
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) run(() => replaceBrandAssetAction(asset.id, file));
                }}
              />
              <TextButton
                className="text-caption"
                disabled={pending}
                onClick={() => replaceRef.current?.click()}
              >
                Replace
              </TextButton>
              <TextButton
                className="text-caption"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(`Remove "${asset.name}"? Documents using it fall back to the account default.`)) {
                    run(() => removeBrandAssetAction(asset.id));
                  }
                }}
              >
                Remove
              </TextButton>
            </span>
            {error ? (
              <span role="alert" className="text-caption-strong text-ink">
                <span aria-hidden="true">! </span>
                {error}
              </span>
            ) : null}
          </span>
        </TCell>
      ) : null}
    </TRow>
  );
}

function UploadForm() {
  const [state, action, pending] = useActionState(uploadBrandAssetAction, emptyBrandAssetState);
  const errors = state.fieldErrors ?? {};
  // Submitting with an empty file input can only ever come back as a field
  // error, so the button stays unavailable until something is actually picked.
  const [hasFile, setHasFile] = React.useState(false);

  return (
    <form action={action} className="flex flex-col gap-sm rounded-lg border border-hairline p-md">
      <p className="text-caption-strong text-ink">Add a logo</p>

      {state.message ? (
        <p
          role="alert"
          className="rounded-sm border border-hairline bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
        >
          {state.status === "error" ? <span aria-hidden="true">! </span> : null}
          {state.message}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-md sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Input name="name" label="Name" placeholder="e.g. Acme Studio" error={errors.name} disabled={pending} />
        <Select
          name="placement"
          label="Placement"
          defaultValue="header_left"
          options={PLACEMENT_OPTIONS}
          error={errors.placement}
          disabled={pending}
        />
      </div>

      <Field
        label="File"
        htmlFor="brand-file"
        hintId="brand-file-hint"
        errorId="brand-file-error"
        hint="PNG, JPG or SVG, up to 2 MB raster / 512 KB SVG. An uploaded SVG is sanitised before it is stored."
        error={errors.file}
      >
        <input
          id="brand-file"
          name="file"
          type="file"
          accept={ACCEPT_ATTRIBUTE}
          disabled={pending}
          onChange={(event) => setHasFile((event.target.files?.length ?? 0) > 0)}
          aria-invalid={errors.file ? true : undefined}
          aria-describedby={errors.file ? "brand-file-error" : "brand-file-hint"}
          className="w-full rounded-sm border border-hairline bg-canvas px-sm py-[9px] text-ink file:mr-sm file:cursor-pointer file:rounded-pill file:border-0 file:bg-primary file:px-[16px] file:py-[7px] file:text-button-utility file:text-on-primary disabled:cursor-not-allowed disabled:bg-canvas-parchment disabled:text-ink-muted-48"
        />
      </Field>

      <div>
        <Button type="submit" size="compact" disabled={pending || !hasFile}>
          {pending ? "Uploading…" : "Upload logo"}
        </Button>
      </div>
    </form>
  );
}
