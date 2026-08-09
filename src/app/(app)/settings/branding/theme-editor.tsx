"use client";

import * as React from "react";
import { useActionState, useTransition } from "react";

import { Button, Card, CardHeader, Checkbox, Input, Select, TextButton, Textarea } from "@/components/ui";
import {
  deleteThemeAction,
  duplicateThemeAction,
  saveThemeAction,
  setDefaultThemeAction,
} from "@/lib/settings/actions";
import { LAYOUT_TEMPLATES, emptySettingsState } from "@/lib/settings/schema";
import type { Theme } from "@/db/schema";

/**
 * The theme editor (§5.1.2).
 *
 * A theme controls how a *document* is rendered — its palette, its fonts, which
 * fields appear, what the footer says. That is a different visual system from
 * the application chrome around it, which is why hex values are legitimate here
 * and only here: they are data the user chooses, stored in the `themes` table
 * and applied to a PDF, not styling for this page. The controls themselves are
 * the standard design-system primitives.
 *
 * The live preview mirrors the stored values so §5.1.2's "live preview so the
 * user can see the final appearance before applying changes" is satisfied
 * without a round trip.
 */
export function ThemeEditor({ theme, canEdit }: { theme: Theme; canEdit: boolean }) {
  const [state, action, pending] = useActionState(saveThemeAction, emptySettingsState);
  const errors = state.fieldErrors ?? {};

  const [primaryColor, setPrimaryColor] = React.useState(theme.primaryColor);
  const [textColor, setTextColor] = React.useState(theme.textColor);
  const [backgroundColor, setBackgroundColor] = React.useState(theme.backgroundColor);
  const [headerBackground, setHeaderBackground] = React.useState(
    theme.tableHeaderBackgroundColor,
  );
  const [headingFontSizePt, setHeadingFontSizePt] = React.useState(theme.headingFontSizePt);

  return (
    <Card>
      <CardHeader
        title={theme.name}
        description={theme.isSystem ? "Built in — duplicate it to make changes of your own." : theme.description ?? undefined}
        action={<ThemeRowActions themeId={theme.id} isDefault={theme.isDefault} isSystem={theme.isSystem} canEdit={canEdit} />}
      />

      <form action={action} className="mt-md grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <input type="hidden" name="id" value={theme.id} />

        <div className="flex flex-col gap-md">
          {state.message ? (
            <p
              role="alert"
              className={`rounded-sm border px-sm py-xs text-caption-strong text-ink ${
                state.status === "error" ? "border-ink" : "border-hairline"
              } bg-canvas-parchment`}
            >
              {state.status === "error" ? <span aria-hidden="true">! </span> : null}
              {state.message}
            </p>
          ) : null}

          <fieldset disabled={!canEdit || pending} className="flex flex-col gap-md">
            <Input name="name" label="Name" defaultValue={theme.name} error={errors.name} />
            <Input name="description" label="Description" defaultValue={theme.description ?? ""} />

            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <Input
                name="primaryColor"
                label="Accent colour"
                value={primaryColor}
                error={errors.primaryColor}
                onChange={(event) => setPrimaryColor(event.target.value)}
                hint="Headings, table header and totals."
              />
              <Input
                name="secondaryColor"
                label="Secondary"
                defaultValue={theme.secondaryColor}
                error={errors.secondaryColor}
              />
              <Input
                name="textColor"
                label="Text"
                value={textColor}
                error={errors.textColor}
                onChange={(event) => setTextColor(event.target.value)}
              />
              <Input
                name="mutedTextColor"
                label="Muted text"
                defaultValue={theme.mutedTextColor}
                error={errors.mutedTextColor}
              />
              <Input
                name="backgroundColor"
                label="Background"
                value={backgroundColor}
                error={errors.backgroundColor}
                onChange={(event) => setBackgroundColor(event.target.value)}
              />
              <Input name="borderColor" label="Rules" defaultValue={theme.borderColor} error={errors.borderColor} />
              <Input
                name="tableHeaderBackgroundColor"
                label="Table header fill"
                value={headerBackground}
                error={errors.tableHeaderBackgroundColor}
                onChange={(event) => setHeaderBackground(event.target.value)}
              />
              <Input
                name="tableHeaderTextColor"
                label="Table header text"
                defaultValue={theme.tableHeaderTextColor}
                error={errors.tableHeaderTextColor}
              />
              <Input
                name="totalsHighlightColor"
                label="Totals highlight"
                defaultValue={theme.totalsHighlightColor}
                error={errors.totalsHighlightColor}
              />
            </div>

            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <Input name="headingFontFamily" label="Heading font" defaultValue={theme.headingFontFamily} />
              <Input name="bodyFontFamily" label="Body font" defaultValue={theme.bodyFontFamily} />
              <Input name="baseFontSizePt" label="Body size (pt)" defaultValue={theme.baseFontSizePt} error={errors.baseFontSizePt} />
              <Input
                name="headingFontSizePt"
                label="Heading size (pt)"
                value={headingFontSizePt}
                error={errors.headingFontSizePt}
                onChange={(event) => setHeadingFontSizePt(event.target.value)}
              />
              <Select
                name="layoutTemplateKey"
                label="Layout"
                defaultValue={theme.layoutTemplateKey}
                options={LAYOUT_TEMPLATES.map((option) => ({ ...option }))}
                containerClassName="sm:col-span-2"
              />
            </div>

            <div className="grid grid-cols-1 gap-xs sm:grid-cols-2">
              <Checkbox name="showLogo" label="Show the logo" defaultChecked={theme.showLogo} />
              <Checkbox name="showDeliveryDate" label="Show the delivery date" defaultChecked={theme.showDeliveryDate} />
              <Checkbox name="showDueDate" label="Show the due date" defaultChecked={theme.showDueDate} />
              <Checkbox name="showDiscountColumn" label="Show the discount column" defaultChecked={theme.showDiscountColumn} />
              <Checkbox name="showTaxColumn" label="Show the tax column" defaultChecked={theme.showTaxColumn} />
              <Checkbox name="showTaxBreakdown" label="Show the tax breakdown" defaultChecked={theme.showTaxBreakdown} />
              <Checkbox name="showNotes" label="Show notes" defaultChecked={theme.showNotes} />
              <Checkbox name="showPaymentInstructions" label="Show payment instructions" defaultChecked={theme.showPaymentInstructions} />
              <Checkbox name="showBankDetails" label="Show bank details" defaultChecked={theme.showBankDetails} />
              <Checkbox name="showSignatureBlock" label="Show a signature block" defaultChecked={theme.showSignatureBlock} />
            </div>

            <Textarea name="footerText" label="Footer" rows={2} defaultValue={theme.footerText ?? ""} />
            <Input name="thankYouNote" label="Thank-you note" defaultValue={theme.thankYouNote ?? ""} />
            <Textarea name="paymentTermsText" label="Payment terms" rows={2} defaultValue={theme.paymentTermsText ?? ""} />
            <Textarea name="legalDisclaimer" label="Legal disclaimer" rows={2} defaultValue={theme.legalDisclaimer ?? ""} />
          </fieldset>

          {canEdit ? (
            <div>
              <Button type="submit" size="compact" disabled={pending}>
                {pending ? "Saving…" : "Save theme"}
              </Button>
            </div>
          ) : (
            <p className="text-caption text-ink-muted-48">
              Your account cannot change branding.
            </p>
          )}
        </div>

        <ThemePreview
          primaryColor={primaryColor}
          textColor={textColor}
          backgroundColor={backgroundColor}
          headerBackground={headerBackground}
          headingFontSizePt={headingFontSizePt}
        />
      </form>
    </Card>
  );
}

/**
 * A miniature of the document the theme produces.
 *
 * The inline `style` here is not a design-system violation: these are *user
 * data* — the colours stored on the theme row — being previewed, exactly as they
 * will be applied to the rendered document. A Tailwind token could not express
 * them, since the whole point is that the user picked them.
 */
function ThemePreview({
  primaryColor,
  textColor,
  backgroundColor,
  headerBackground,
  headingFontSizePt,
}: {
  primaryColor: string;
  textColor: string;
  backgroundColor: string;
  headerBackground: string;
  headingFontSizePt: string;
}) {
  const safe = (value: string, fallback: string) =>
    /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;

  // Same unit the real renderer uses (`src/lib/render/styles.ts#pt`) and the
  // same clamp range `resolveRenderTheme` applies, so the miniature can't
  // render a size a real document never could.
  const parsedHeadingSize = Number(headingFontSizePt);
  const headingSizePt = Number.isFinite(parsedHeadingSize)
    ? Math.min(48, Math.max(10, parsedHeadingSize))
    : 22;

  return (
    <div className="rounded-lg border border-hairline p-md">
      <p className="mb-sm text-caption text-ink-muted-80">Preview</p>
      <div
        className="rounded-sm border border-hairline p-md text-fine-print"
        style={{ backgroundColor: safe(backgroundColor, "#ffffff"), color: safe(textColor, "#1d1d1f") }}
      >
        <p style={{ color: safe(primaryColor, "#0066cc"), fontSize: `${headingSizePt}pt`, fontWeight: 600 }}>
          INVOICE
        </p>
        <p className="mt-xs">INV-26-004 · 14 Apr 2026</p>

        <table className="mt-sm w-full border-collapse text-left">
          <thead>
            <tr style={{ backgroundColor: safe(headerBackground, "#f5f5f7") }}>
              <th className="p-[4px] font-normal">Description</th>
              <th className="p-[4px] text-right font-normal">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="p-[4px]">Consultancy day rate × 2</td>
              <td className="p-[4px] text-right">1,700.00</td>
            </tr>
            <tr>
              <td className="p-[4px]">Managed hosting</td>
              <td className="p-[4px] text-right">180.00</td>
            </tr>
          </tbody>
        </table>

        <p className="mt-sm text-right" style={{ color: safe(primaryColor, "#0066cc"), fontWeight: 600 }}>
          Total £2,256.00
        </p>
      </div>
    </div>
  );
}

export function ThemeRowActions({
  themeId,
  isDefault,
  isSystem,
  canEdit,
}: {
  themeId: string;
  isDefault: boolean;
  isSystem: boolean;
  canEdit: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = React.useState<string | null>(null);

  if (!canEdit) return null;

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
    <span className="flex flex-col items-end gap-xxs">
      <span className="flex items-center gap-sm">
        {isDefault ? (
          <span className="text-caption text-ink-muted-48">Account default</span>
        ) : (
          <TextButton
            className="text-caption"
            disabled={pending}
            onClick={() => run(() => setDefaultThemeAction(themeId))}
          >
            Make default
          </TextButton>
        )}
        <TextButton
          className="text-caption"
          disabled={pending}
          onClick={() => run(() => duplicateThemeAction(themeId))}
        >
          Duplicate
        </TextButton>
        {!isSystem && !isDefault ? (
          <TextButton
            className="text-caption"
            disabled={pending}
            onClick={() => run(() => deleteThemeAction(themeId))}
          >
            Delete
          </TextButton>
        ) : null}
      </span>
      {error ? (
        <span role="alert" className="text-caption-strong text-ink">
          <span aria-hidden="true">! </span>
          {error}
        </span>
      ) : null}
    </span>
  );
}
