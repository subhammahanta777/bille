"use client";

import Link from "next/link";
import * as React from "react";
import { useActionState } from "react";

import {
  Button,
  Card,
  CardHeader,
  Input,
  MoneyText,
  Select,
  TextButton,
  Textarea,
  cn,
} from "@/components/ui";
import { saveDocumentAction } from "@/lib/documents/actions";
import {
  blankLine,
  emptyDocumentFormState,
  totalsFor,
  type EditorLine,
  type LineInput,
} from "@/lib/documents/schema";
import { DOCUMENT_TYPE_META, addDaysIso, type DocumentType } from "@/lib/documents/types";
import { zero } from "@/lib/money/money";
import { LAYOUT_TEMPLATES } from "@/lib/settings/schema";

import { DocumentPreview } from "./document-preview";

/**
 * The document editor (§4.2).
 *
 * Line items are held in React state and submitted as one JSON `payload` field,
 * which the Server Action re-validates against **the same zod schema this
 * component imports**. The browser's validation is a courtesy that saves a round
 * trip; the server's is the one that counts, and they cannot drift because
 * there is exactly one schema.
 *
 * The running totals are computed with `calculateDocumentTotals` — the identical
 * function the action writes to the database with. `src/lib/money` is pure
 * decimal.js with no server dependency, so the figure on screen while typing is
 * produced by the same engine, with the same rounding policy, as the figure that
 * is stored. Nothing here does arithmetic on a raw number.
 */

export interface CatalogueOption {
  id: string;
  name: string;
  lineDescription: string;
  unit: string;
  unitPriceMajor: string;
  taxRatePercent: string;
  currency: string;
}

export interface ClientChoice {
  id: string;
  companyName: string;
  currency: string;
  defaultPaymentTermsDays: number | null;
}

export interface ThemeChoice {
  id: string;
  name: string;
}

export interface BrandAssetChoice {
  id: string;
  name: string;
}

export interface DocumentEditorProps {
  /** Empty for a new document. */
  documentId?: string;
  initial: {
    documentType: DocumentType;
    clientId: string;
    issueDate: string;
    deliveryDate: string;
    dueDate: string;
    currency: string;
    reference: string;
    notes: string;
    footerText: string;
    paymentInstructions: string;
    depositPercent: string;
    /** Empty for "use the account/document-type default" (§5.1.2's precedence). */
    themeId: string;
    /** Empty for "use the theme's/account's default" (§5.1.3's precedence). */
    brandAssetId: string;
    /** Empty for "use the theme's own layout" (R6 precedence). */
    layoutTemplateKey: string;
    lines: EditorLine[];
  };
  clients: readonly ClientChoice[];
  catalogue: readonly CatalogueOption[];
  /** This business's themes, for the per-document override below. */
  themes: readonly ThemeChoice[];
  /** This business's logos, for the per-document override below. */
  brandAssets: readonly BrandAssetChoice[];
  /** What the number will be when this document is issued. */
  numberPreview: string;
  defaultTaxRatePercent: string;
  defaultPaymentTermsDays: number;
  canIssue: boolean;
}


/**
 * Immediate feedback for a percentage that cannot be right.
 *
 * These fields are `type="text"` with `inputMode="decimal"` on purpose — the
 * editor keeps money and rates as strings so decimal precision survives the
 * round trip, which `type="number"` would not guarantee. The cost of that
 * choice is that the browser enforces no range, so an impossible rate was only
 * refused by the schema at save time, after the work of filling the form.
 *
 * Deliberately quiet about anything it cannot judge: a half-typed "1." or a
 * non-numeric string says nothing here and is left to the schema, which owns
 * the real rule. This only speaks when the value is unambiguously out of range.
 */
function percentRangeError(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  if (parsed < 0) return "Cannot be negative.";
  if (parsed > 100) return "Cannot be more than 100%.";
  return undefined;
}

export function DocumentEditor({
  documentId,
  initial,
  clients,
  catalogue,
  themes,
  brandAssets,
  numberPreview,
  defaultTaxRatePercent,
  defaultPaymentTermsDays,
  canIssue,
}: DocumentEditorProps) {
  const [state, formAction, pending] = useActionState(saveDocumentAction, emptyDocumentFormState);

  /*
   * Not state. The type is settled before this screen opens — by the route
   * (`/invoices/new?type=…`, which every list's own "New …" button sets) or by
   * the draft being reopened — and the server has already numbered the page
   * from it: the heading, `numberPreview` and the issue button all come from
   * that one decision. A dropdown here could change the type without changing
   * any of them, which is how an editor headed "New invoice", promising
   * INV-26-002, ends up submitting an estimate.
   */
  const documentType = initial.documentType;
  const [clientId, setClientId] = React.useState(initial.clientId);
  const [issueDate, setIssueDate] = React.useState(initial.issueDate);
  const [deliveryDate, setDeliveryDate] = React.useState(initial.deliveryDate);
  const [dueDate, setDueDate] = React.useState(initial.dueDate);
  const [currency, setCurrency] = React.useState(initial.currency);
  const [reference, setReference] = React.useState(initial.reference);
  const [notes, setNotes] = React.useState(initial.notes);
  const [footerText, setFooterText] = React.useState(initial.footerText);
  const [paymentInstructions, setPaymentInstructions] = React.useState(initial.paymentInstructions);
  const [depositPercent, setDepositPercent] = React.useState(initial.depositPercent);
  const [themeId, setThemeId] = React.useState(initial.themeId);
  const [brandAssetId, setBrandAssetId] = React.useState(initial.brandAssetId);
  const [layoutTemplateKey, setLayoutTemplateKey] = React.useState(initial.layoutTemplateKey);
  const [lines, setLines] = React.useState<EditorLine[]>(
    initial.lines.length > 0 ? initial.lines : [blankLine(defaultTaxRatePercent)],
  );

  /**
   * Shown by default — the sheet is the reason this layout exists — but held
   * here rather than inside `DocumentPreview` because collapsing it has to
   * widen the form, and the grid below is what decides that.
   */
  const [previewOpen, setPreviewOpen] = React.useState(true);

  const errors = state.fieldErrors ?? {};

  const updateLine = (key: string, patch: Partial<LineInput>) => {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  };

  const removeLine = (key: string) => {
    setLines((current) =>
      current.length === 1 ? current : current.filter((line) => line.key !== key),
    );
  };

  const addCatalogueItem = (productId: string) => {
    const option = catalogue.find((item) => item.id === productId);
    if (!option) return;
    setLines((current) => [
      ...current.filter((line) => line.description !== "" || line.unitPrice !== "0"),
      {
        ...blankLine(option.taxRatePercent),
        productId: option.id,
        description: option.lineDescription,
        unit: option.unit,
        unitPrice: option.unitPriceMajor,
      },
    ]);
  };

  /*
   * Totals recompute on every keystroke. `totalsFor` throws on input the money
   * engine cannot parse (a half-typed "1." for instance), which is expected
   * while typing — the summary falls back to zero and the field-level errors do
   * the explaining.
   */
  const totals = React.useMemo(() => {
    try {
      return totalsFor({ currency, lines, depositPercent });
    } catch {
      return null;
    }
  }, [currency, lines, depositPercent]);

  const payload = React.useMemo(
    () =>
      JSON.stringify({
        documentType,
        clientId: clientId || null,
        issueDate,
        deliveryDate,
        dueDate,
        currency,
        reference,
        notes,
        footerText,
        paymentInstructions,
        depositPercent,
        themeId,
        brandAssetId,
        layoutTemplateKey,
        lines: lines.map((line) => ({
          productId: line.productId ?? null,
          description: line.description,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.unitPrice,
          discountPercent: line.discountPercent,
          taxRatePercent: line.taxRatePercent,
        })),
      }),
    [
      documentType,
      clientId,
      issueDate,
      deliveryDate,
      dueDate,
      currency,
      reference,
      notes,
      footerText,
      paymentInstructions,
      depositPercent,
      themeId,
      brandAssetId,
      layoutTemplateKey,
      lines,
    ],
  );

  const meta = DOCUMENT_TYPE_META[documentType];

  return (
    /*
     * Form on the left, the document itself on the right — the preview is a
     * sibling of the fields, not a separate screen, so a change to a theme, a
     * logo, a line or a note is visible where it was made.
     *
     * The split is weighted towards the sheet rather than the form. At the
     * 1440px the shell locks to, a 400px column scales an A4 page to about
     * 0.5, which puts 10pt table rows at 5pt on screen — the shape of a
     * document, not something anyone can read. Giving it up to 560px lands
     * around 0.7, and the form does not miss the width: its widest row is six
     * line-item fields, which were being stretched, not filled.
     *
     * Collapsed, the preview column disappears entirely and the form gets the
     * lot — which is the right layout for someone typing twenty lines.
     */
    <form
      action={formAction}
      className={cn(
        "grid grid-cols-1 gap-lg xl:items-start",
        // Near-even so the sheet renders close to true A4 rather than squeezed
        // into a 560px sidebar at ~0.7 scale — the same widening the landing
        // builder got. Collapsed, the form takes the whole width.
        previewOpen &&
          "xl:h-[calc(100dvh-2rem)] xl:min-h-[680px] xl:max-h-[900px] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:overflow-hidden",
      )}
    >
      <input type="hidden" name="id" value={documentId ?? ""} />
      <input type="hidden" name="payload" value={payload} />

      <div
        className={cn(
          "flex flex-col gap-lg",
          previewOpen && "xl:h-full xl:overflow-y-auto xl:overscroll-contain xl:pr-xs",
        )}
      >
        {state.message ? (
          <p
            role="alert"
            className="rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
          >
            <span aria-hidden="true">! </span>
            {state.message}
            {state.upgrade ? (
              <>
                {" "}
                <Link href="/settings/billing" className="text-caption-strong text-action">
                  See plans →
                </Link>
              </>
            ) : null}
          </p>
        ) : null}

        <Card>
          <CardHeader
            title="Document"
            description={`Will be numbered ${numberPreview} when issued.`}
          />

          <div className="mt-md grid grid-cols-1 gap-md sm:grid-cols-2">
            <div className="flex flex-col gap-xxs">
              <span className="text-caption-strong text-ink">Type</span>
              <p className="rounded-sm border border-hairline bg-canvas-parchment px-sm py-[9px] text-body text-ink">
                {meta.label}
              </p>
            </div>

            <Select
              label="Client"
              value={clientId}
              error={errors.clientId}
              placeholder="Choose a client"
              onChange={(event) => {
                const id = event.target.value;
                setClientId(id);
                const chosen = clients.find((client) => client.id === id);
                if (chosen) {
                  setCurrency(chosen.currency);
                  setDueDate(
                    addDaysIso(
                      issueDate,
                      chosen.defaultPaymentTermsDays ?? defaultPaymentTermsDays,
                    ),
                  );
                }
              }}
              options={clients.map((client) => ({ value: client.id, label: client.companyName }))}
            />

            <Input
              label="Currency"
              value={currency}
              error={errors.currency}
              maxLength={3}
              onChange={(event) => setCurrency(event.target.value.toUpperCase())}
            />

            <Input
              type="date"
              label="Issue date"
              value={issueDate}
              error={errors.issueDate}
              onChange={(event) => setIssueDate(event.target.value)}
            />

            <div className="flex flex-col gap-xxs">
              <Input
                type="date"
                label="Due date"
                value={dueDate}
                // A due date before the issue date is not a typo the server
                // should catch on save — it is nonsense the field can refuse
                // outright. `min` makes the browser's own date picker grey out
                // the impossible days and blocks submission, so the constraint
                // is visible while choosing rather than reported afterwards.
                min={issueDate || undefined}
                error={
                  errors.dueDate ??
                  (dueDate && issueDate && dueDate < issueDate
                    ? "The due date cannot be before the issue date."
                    : undefined)
                }
                onChange={(event) => setDueDate(event.target.value)}
              />
              <div className="flex items-center gap-sm">
                {[7, 14, 30].map((days) => (
                  <TextButton
                    key={days}
                    className="text-caption"
                    onClick={() => setDueDate(addDaysIso(issueDate, days))}
                  >
                    {days} days
                  </TextButton>
                ))}
              </div>
            </div>

            <Input
              type="date"
              label="Delivery date"
              value={deliveryDate}
              error={errors.deliveryDate}
              onChange={(event) => setDeliveryDate(event.target.value)}
            />

            <Input
              label="Your reference"
              value={reference}
              maxLength={120}
              hint="The client's purchase order number, if they use one."
              onChange={(event) => setReference(event.target.value)}
            />

            {meta.billable ? (
              <Input
                label="Deposit requested (%)"
                value={depositPercent}
                inputMode="decimal"
                error={errors.depositPercent}
                hint="Leave blank for none."
                onChange={(event) => setDepositPercent(event.target.value)}
              />
            ) : null}

            {/*
              Appearance, folded away.

              Raising an invoice is an operational task; theme, template and
              logo are a design decision, and three selects sitting inline
              between the due date and the line items asked for that decision
              every single time. All three already default correctly — the
              account's theme, the theme's layout, the theme's logo — so the
              common case is to touch none of them.

              A native <details> rather than state: it is a disclosure, the
              browser gives keyboard and screen-reader behaviour for free, and
              the fields inside stay in the DOM so their values still submit
              whether or not it has been opened.
            */}
            <details className="group border-t border-hairline pt-md">
              <summary className="cursor-pointer list-none text-caption-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus">
                <span className="group-open:hidden">Customise appearance</span>
                <span className="hidden group-open:inline">Appearance</span>
                <span className="ml-xs text-caption text-ink-muted-48">
                  <span className="group-open:hidden">theme, template, logo</span>
                  <span className="hidden group-open:inline">applies to this document only</span>
                </span>
              </summary>

              <div className="mt-md flex flex-col gap-md">
              {themes.length > 0 ? (
                <Select
                  label="Theme"
                  value={themeId}
                  error={errors.themeId}
                  placeholder="Account default"
                  hint="Overrides the account and document-type default for this document only."
                  onChange={(event) => setThemeId(event.target.value)}
                  options={themes.map((theme) => ({ value: theme.id, label: theme.name }))}
                />
              ) : null}

              <Select
                label="Template"
                value={layoutTemplateKey}
                error={errors.layoutTemplateKey}
                placeholder="Theme's layout"
                hint="Overrides the theme's layout for this document only."
                onChange={(event) => setLayoutTemplateKey(event.target.value)}
                options={LAYOUT_TEMPLATES.map((template) => ({
                  value: template.value,
                  label: template.label,
                }))}
              />

              {brandAssets.length > 1 ? (
                <Select
                  label="Logo"
                  value={brandAssetId}
                  error={errors.brandAssetId}
                  placeholder="Theme default"
                  hint="Overrides the theme and account default logo for this document only."
                  onChange={(event) => setBrandAssetId(event.target.value)}
                  options={brandAssets.map((asset) => ({ value: asset.id, label: asset.name }))}
                />
              ) : null}
              </div>
            </details>
          </div>
        </Card>

        <Card padding="lg">
          <CardHeader
            title="Lines"
            description="Quantity × unit price, less any line discount, plus tax at the rate shown."
            action={
              catalogue.length > 0 ? (
                <Select
                  aria-label="Add from the catalogue"
                  value=""
                  placeholder="Add from catalogue"
                  className="min-w-[220px]"
                  onChange={(event) => {
                    addCatalogueItem(event.target.value);
                    event.target.value = "";
                  }}
                  options={catalogue.map((item) => ({ value: item.id, label: item.name }))}
                />
              ) : null
            }
          />

          <div className="mt-md flex flex-col gap-md">
            {lines.map((line, index) => (
              /*
                A line is a stacked block, not a twelve-column row: at `md`
                (734px here) the old grid put Qty in one twelfth of whatever the
                form column happened to be, which in the split editor was around
                28px — enough to clip "100". Description spans the width; the
                figures sit in an even grid whose smallest cell stays legible;
                the net and the remove control share the last row.
              */
              <div
                key={line.key}
                className="flex flex-col gap-sm border-b border-hairline pb-md last:border-b-0 last:pb-0"
              >
                <Input
                  label={index === 0 ? "Description" : undefined}
                  aria-label="Description"
                  value={line.description}
                  error={errors[`lines.${index}.description`]}
                  onChange={(event) => updateLine(line.key, { description: event.target.value })}
                />

                <div className="grid grid-cols-2 gap-sm sm:grid-cols-3 lg:grid-cols-5">
                  <Input
                    label={index === 0 ? "Qty" : undefined}
                    aria-label="Quantity"
                    inputMode="decimal"
                    value={line.quantity}
                    error={errors[`lines.${index}.quantity`]}
                    onChange={(event) => updateLine(line.key, { quantity: event.target.value })}
                  />
                  <Input
                    label={index === 0 ? "Unit" : undefined}
                    aria-label="Unit"
                    value={line.unit ?? ""}
                    onChange={(event) => updateLine(line.key, { unit: event.target.value })}
                  />
                  <Input
                    label={index === 0 ? "Unit price" : undefined}
                    aria-label="Unit price"
                    inputMode="decimal"
                    value={line.unitPrice}
                    error={errors[`lines.${index}.unitPrice`]}
                    onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })}
                  />
                  <Input
                    label={index === 0 ? "Disc %" : undefined}
                    aria-label="Discount percent"
                    inputMode="decimal"
                    value={line.discountPercent ?? "0"}
                    error={
                      errors[`lines.${index}.discountPercent`] ?? percentRangeError(line.discountPercent)
                    }
                    onChange={(event) => updateLine(line.key, { discountPercent: event.target.value })}
                  />
                  <Input
                    label={index === 0 ? "Tax %" : undefined}
                    aria-label="Tax rate percent"
                    inputMode="decimal"
                    value={line.taxRatePercent}
                    error={
                      errors[`lines.${index}.taxRatePercent`] ?? percentRangeError(line.taxRatePercent)
                    }
                    onChange={(event) => updateLine(line.key, { taxRatePercent: event.target.value })}
                  />
                </div>

                <div className="flex items-center justify-between gap-sm">
                  <span className="tabular-nums text-body text-ink">
                    {totals?.lines[index] ? (
                      <MoneyText value={totals.lines[index]!.net} />
                    ) : (
                      <MoneyText value={zero(isCurrencyCode(currency) ? currency : "GBP")} />
                    )}
                  </span>
                  {lines.length > 1 ? (
                    <TextButton className="text-caption" onClick={() => removeLine(line.key)}>
                      Remove
                      <span className="sr-only"> line {index + 1}</span>
                    </TextButton>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          {errors.lines ? (
            <p role="alert" className="mt-sm text-caption-strong text-ink">
              <span aria-hidden="true">! </span>
              {errors.lines}
            </p>
          ) : null}

          <div className="mt-md">
            <Button
              variant="secondary"
              size="compact"
              onClick={() => setLines((current) => [...current, blankLine(defaultTaxRatePercent)])}
            >
              Add a line
            </Button>
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader title="Notes and terms" />
            <div className="mt-md flex flex-col gap-md">
              <Textarea
                label="Notes shown on the document"
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
              <Textarea
                label="Payment instructions"
                rows={2}
                value={paymentInstructions}
                hint="Leave blank to use the wording from settings."
                onChange={(event) => setPaymentInstructions(event.target.value)}
              />
              <Textarea
                label="Footer"
                rows={2}
                value={footerText}
                onChange={(event) => setFooterText(event.target.value)}
              />
            </div>
          </Card>

          <Card tone="parchment">
            <CardHeader title="Totals" />
            {totals ? (
              <dl className="mt-md flex flex-col gap-sm">
                <Row label="Subtotal" value={<MoneyText value={totals.subtotal} />} />
                {totals.discountTotal.amount !== 0 ? (
                  <Row label="Discount" value={<MoneyText value={totals.discountTotal} />} />
                ) : null}
                <Row label="Net" value={<MoneyText value={totals.netTotal} />} />
                {totals.taxBreakdown.map((row) => (
                  <Row
                    key={row.ratePercent}
                    label={`Tax at ${row.ratePercent}%`}
                    value={<MoneyText value={row.tax} />}
                  />
                ))}
                <Row
                  label="Total"
                  value={<MoneyText value={totals.total} emphasis="strong" />}
                />
                {totals.deposit ? (
                  <>
                    <Row label="Deposit" value={<MoneyText value={totals.deposit} />} />
                    <Row
                      label="Balance after deposit"
                      value={<MoneyText value={totals.balanceAfterDeposit} />}
                    />
                  </>
                ) : null}
              </dl>
            ) : (
              <p className="mt-md text-caption text-ink-muted-80">
                Finish typing the quantities and prices to see the totals.
              </p>
            )}
          </Card>
        </div>

        <div className="flex flex-wrap items-center gap-sm">
          <Button type="submit" name="intent" value="draft" variant="secondary" disabled={pending}>
            {pending ? "Saving…" : "Save draft"}
          </Button>
          {canIssue ? (
            <Button type="submit" name="intent" value="issue" disabled={pending}>
              {pending ? "Saving…" : `Issue ${meta.label.toLowerCase()}`}
            </Button>
          ) : null}
          <span className="text-caption text-ink-muted-48">
            A draft can be changed freely. Issuing allocates {numberPreview} and freezes the figures.
          </span>
        </div>
      </div>

      <DocumentPreview
        payload={payload}
        documentId={documentId}
        title={`${meta.label} ${numberPreview} preview`}
        open={previewOpen}
        onOpenChange={setPreviewOpen}
      />
    </form>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-md">
      <dt className="text-caption text-ink-muted-80">{label}</dt>
      <dd className="text-body text-ink">{value}</dd>
    </div>
  );
}

/** A half-typed currency box must not crash the totals panel. */
function isCurrencyCode(value: string): boolean {
  return /^[A-Z]{3}$/.test(value);
}
