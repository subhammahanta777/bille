"use client";

import * as React from "react";

import {
  Button,
  Card,
  CardHeader,
  Checkbox,
  Input,
  Select,
  TextButton,
  Textarea,
} from "@/components/ui";
import { CURRENCY_OPTIONS } from "@/lib/clients/schema";
import { addDaysIso } from "@/lib/documents/types";
import {
  GUEST_MAX_LINES,
  guestDraftSchema,
  type GuestDraft,
  type GuestLine,
} from "@/lib/landing/draft";
import { DEFAULT_GUEST_THEME_KEY } from "@/lib/landing/themes";
import { useGuestDraft, type GuestDraftContent } from "@/lib/landing/use-guest-draft";

import { AuthGate } from "./auth-gate";
import { GuestPreview } from "./guest-preview";
import { LogoUpload } from "./logo-upload";
import { TemplatePicker } from "./template-picker";
import { ThemePicker } from "./theme-picker";

/**
 * The landing page's invoice builder — the whole product, minus the account.
 *
 * Deliberately the same shape as `documents/document-editor.tsx`: fields on the
 * left, the real sheet on the right, one draft object feeding both. What
 * differs is everything about trust and persistence. There is no business, so
 * the theme comes from `GUEST_THEME_PRESETS` rather than a `themes` row and the
 * logo is a `data:` URI rather than a `brand_assets` id; there is no session, so
 * the draft lives in `localStorage` under the rules `useGuestDraft` documents;
 * and there is no Server Action to save to, so the download button is a wall
 * (`AuthGate`) rather than a submit.
 *
 * `guestDraftSchema` runs here for the messages only. `/api/landing/preview`
 * and `claimGuestDraftAction` each validate the same schema server-side, and
 * those are the copies that count — this one exists so a visitor is told about
 * a malformed quantity before they are asked to sign up for it.
 */

type GuestBusiness = GuestDraft["business"];
type GuestClient = GuestDraft["client"];

/** A line plus the identity React needs to keep inputs attached while the list moves. */
type BuilderLine = GuestLine & { key: string };

/** Currencies come from the client's country, but something has to be in the box. */
// USD, matching the pricing page and the onboarding default. A signed-up
// business gets a currency suggested from its country (see
// `defaultsForCountry`); an anonymous visitor has no country to read, so the
// neutral default is the one the rest of the public surface quotes.
const DEFAULT_CURRENCY = "USD";

/** Matches the authenticated editor's own default terms. */
const DEFAULT_TERMS_DAYS = 14;

function blankBusiness(): GuestBusiness {
  return {
    name: "",
    email: "",
    phone: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    postalCode: "",
    country: "",
    taxNumber: "",
  };
}

function blankClient(): GuestClient {
  return {
    companyName: "",
    contactPerson: "",
    email: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    postalCode: "",
    country: "",
    taxNumber: "",
  };
}

/**
 * Seeded with figures the money engine can already parse, so an untouched form
 * renders a sheet instead of a 204 — the first thing a visitor sees should be
 * an invoice, not an empty frame.
 */
function blankLine(): GuestLine {
  return {
    description: "",
    quantity: "1",
    unit: "",
    unitPrice: "0",
    discountPercent: "0",
    taxRatePercent: "0",
    saveToCatalogue: true,
  };
}

export interface InvoiceBuilderProps {
  /** Whether Google SSO is configured. Read on the server; a client cannot see env. */
  googleEnabled: boolean;
  /**
   * Today, as the server saw it. `new Date()` during a client render would give
   * the server and the browser different dates either side of midnight UTC and
   * hydrate a date input with a value the markup does not have.
   */
  todayIso: string;
  /** Crop the on-page sheet to a useful document window; Expand still shows full A4. */
  compactPreview?: boolean;
}

export function InvoiceBuilder({ googleEnabled, todayIso, compactPreview = false }: InvoiceBuilderProps) {
  const [business, setBusiness] = React.useState<GuestBusiness>(blankBusiness);
  const [client, setClient] = React.useState<GuestClient>(blankClient);
  const [currency, setCurrency] = React.useState(DEFAULT_CURRENCY);
  const [issueDate, setIssueDate] = React.useState(todayIso);
  const [dueDate, setDueDate] = React.useState(() => addDaysIso(todayIso, DEFAULT_TERMS_DAYS));
  const [reference, setReference] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [themeKey, setThemeKey] = React.useState(DEFAULT_GUEST_THEME_KEY);
  const [layoutTemplateKey, setLayoutTemplateKey] =
    React.useState<GuestDraft["layoutTemplateKey"]>("classic");
  const [logo, setLogo] = React.useState<string | null>(null);
  const [lines, setLines] = React.useState<BuilderLine[]>(() => [{ ...blankLine(), key: "line-0" }]);

  /*
   * A counter, not `crypto.randomUUID()`: these keys are rendered into the
   * markup as React keys, so they have to be identical on the server and on the
   * client or hydration will not match them up.
   */
  const nextLineKey = React.useRef(1);
  const mintLine = (line: GuestLine): BuilderLine => ({
    ...line,
    key: `line-${nextLineKey.current++}`,
  });

  /** Errors stay quiet until the visitor asks to download. */
  const [showErrors, setShowErrors] = React.useState(false);

  const content = React.useMemo<GuestDraftContent>(
    () => ({
      business,
      client,
      currency,
      issueDate,
      dueDate,
      reference,
      notes,
      themeKey,
      layoutTemplateKey,
      logo,
      lines: lines.map(({ key, ...line }) => line),
    }),
    [business, client, currency, issueDate, dueDate, reference, notes, themeKey, layoutTemplateKey, logo, lines],
  );

  const store = useGuestDraft(content);

  /*
   * Keyed by the issue's own path — "client.email", "lines.3.unitPrice" — so a
   * field asks for its message by the name it already has, and a schema change
   * that moves a field shows up as a missing message rather than a wrong one.
   */
  const errors = React.useMemo<Record<string, string>>(() => {
    const found: Record<string, string> = {};

    const parsed = guestDraftSchema.safeParse(store.draft);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const path = issue.path.join(".");
        if (!(path in found)) found[path] = issue.message;
      }
    }

    /*
     * `guestDraftSchema` lets the client block stay empty on purpose: someone
     * should be able to type the lines first and name the client last, and the
     * preview has to keep rendering while they do. The *claim* cannot be that
     * relaxed — a document is addressed to somebody, and
     * `claimGuestDraftAction` refuses outright without a name.
     *
     * So the requirement is enforced here as well, where the field is still on
     * screen and still editable. Leaving it to the server means the refusal
     * arrives on the claim page, after the account has been created, with the
     * form gone and nothing the visitor can do about it.
     */
    if (!("client.companyName" in found) && store.draft.client.companyName.trim() === "") {
      found["client.companyName"] = "Say who this invoice is for.";
    }

    return found;
  }, [store.draft]);

  const errorFor = (path: string) => (showErrors ? errors[path] : undefined);

  const updateBusiness = (patch: Partial<GuestBusiness>) =>
    setBusiness((current) => ({ ...current, ...patch }));

  const updateClient = (patch: Partial<GuestClient>) =>
    setClient((current) => ({ ...current, ...patch }));

  const updateLine = (key: string, patch: Partial<GuestLine>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  const removeLine = (key: string) =>
    setLines((current) =>
      current.length === 1 ? current : current.filter((line) => line.key !== key),
    );

  const resumeOffered = () => {
    const offered = store.resumable;
    if (!offered) return;

    setBusiness(offered.business);
    setClient(offered.client);
    setCurrency(offered.currency);
    setIssueDate(offered.issueDate);
    setDueDate(offered.dueDate ?? "");
    setReference(offered.reference);
    setNotes(offered.notes);
    setThemeKey(offered.themeKey);
    setLayoutTemplateKey(offered.layoutTemplateKey);
    setLogo(offered.logo);
    setLines(offered.lines.map(mintLine));
    store.acceptResume();
  };

  return (
    // Weighted towards the sheet for the same reason the editor's is: a 400px
    // column scales an A4 page to about 0.5, which is too small to read the
    // document a visitor is being asked to approve. See `document-editor.tsx`.
    /*
     * Split only at `xl` (1068px in this project's scale — `--breakpoint-lg` is
     * 833px here, not Tailwind's 1024). Below that the form and the sheet stack:
     * a side-by-side at 900px forces the form into ~380px, and 380px is where
     * "FLAT A 105, MILLENIUM ORCHID" starts losing its tail. Stacked, the form
     * gets the full width and the sheet sits under it, still visible. The two
     * columns are near-even so the sheet renders close to true A4 rather than
     * squeezed into a sidebar.
     */
    <div className="grid grid-cols-1 gap-lg xl:h-[calc(100dvh-2rem)] xl:min-h-[680px] xl:max-h-[900px] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-start xl:overflow-hidden">
      <div className="flex min-w-0 flex-col gap-lg xl:h-full xl:overflow-y-auto xl:overscroll-contain xl:pr-xs">
        {store.resumable ? (
          <Card tone="parchment">
            <CardHeader
              title="Resume the invoice you started?"
              description={`${store.resumable.lines.length} line${store.resumable.lines.length === 1 ? "" : "s"} for ${store.resumable.client.companyName || "an unnamed client"}, saved in this browser. Nothing was sent anywhere.`}
            />
            <div className="mt-md flex flex-wrap gap-sm">
              <Button size="compact" onClick={resumeOffered}>
                Resume it
              </Button>
              <Button size="compact" variant="secondary" onClick={store.declineResume}>
                Start fresh
              </Button>
            </div>
          </Card>
        ) : null}

        {store.locked ? (
          <p
            role="alert"
            className="rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
          >
            <span aria-hidden="true">! </span>
            This invoice is open in another tab. Editing is paused here so that tab&apos;s work is
            not overwritten — carry on there, or reload this page to pick it up from where that tab
            left it.
          </p>
        ) : null}

        {/*
          One `disabled` attribute instead of one per control: a fieldset
          disables everything inside it, including the download button, which is
          exactly the read-only state the second tab is meant to be in.
        */}
        <fieldset
          disabled={store.locked}
          className="m-0 flex min-w-0 flex-col gap-lg border-0 p-0"
        >
          <Card>
            <CardHeader
              title="Your business"
              description="Whatever you would put at the top of a letterhead."
            />
            <div className="mt-md grid grid-cols-1 gap-md sm:grid-cols-2">
              <Input
                label="Business name"
                placeholder="Northwind Studio"
                value={business.name}
                error={errorFor("business.name")}
                onChange={(event) => updateBusiness({ name: event.target.value })}
              />
              <Input
                type="email"
                label="Email"
                inputMode="email"
                placeholder="hello@northwind.studio"
                value={business.email ?? ""}
                error={errorFor("business.email")}
                onChange={(event) => updateBusiness({ email: event.target.value })}
              />
              <Input
                type="tel"
                label="Phone"
                value={business.phone}
                onChange={(event) => updateBusiness({ phone: event.target.value })}
              />
              <Input
                label="Address"
                value={business.addressLine1}
                onChange={(event) => updateBusiness({ addressLine1: event.target.value })}
              />
              <Input
                label="Address line 2"
                value={business.addressLine2}
                onChange={(event) => updateBusiness({ addressLine2: event.target.value })}
              />
              <Input
                label="City"
                value={business.city}
                onChange={(event) => updateBusiness({ city: event.target.value })}
              />
              <Input
                label="Postal code"
                value={business.postalCode}
                onChange={(event) => updateBusiness({ postalCode: event.target.value })}
              />
              <Input
                label="Country"
                value={business.country}
                onChange={(event) => updateBusiness({ country: event.target.value })}
              />
              <Input
                label="Tax number"
                value={business.taxNumber}
                hint="VAT, GST or the local equivalent."
                onChange={(event) => updateBusiness({ taxNumber: event.target.value })}
              />
            </div>
          </Card>

          <Card>
            <CardHeader title="Bill to" description="Who is paying this invoice." />
            <div className="mt-md grid grid-cols-1 gap-md sm:grid-cols-2">
              <Input
                label="Client name"
                placeholder="Acme Ltd"
                value={client.companyName}
                error={errorFor("client.companyName")}
                onChange={(event) => updateClient({ companyName: event.target.value })}
              />
              <Input
                label="Contact person"
                placeholder="Jordan Lee"
                value={client.contactPerson}
                onChange={(event) => updateClient({ contactPerson: event.target.value })}
              />
              <Input
                type="email"
                label="Email"
                inputMode="email"
                value={client.email ?? ""}
                error={errorFor("client.email")}
                onChange={(event) => updateClient({ email: event.target.value })}
              />
              <Input
                label="Address"
                value={client.addressLine1}
                onChange={(event) => updateClient({ addressLine1: event.target.value })}
              />
              <Input
                label="Address line 2"
                value={client.addressLine2}
                onChange={(event) => updateClient({ addressLine2: event.target.value })}
              />
              <Input
                label="City"
                value={client.city}
                onChange={(event) => updateClient({ city: event.target.value })}
              />
              <Input
                label="Postal code"
                value={client.postalCode}
                onChange={(event) => updateClient({ postalCode: event.target.value })}
              />
              <Input
                label="Country"
                value={client.country}
                onChange={(event) => updateClient({ country: event.target.value })}
              />
              <Input
                label="Tax number"
                value={client.taxNumber}
                onChange={(event) => updateClient({ taxNumber: event.target.value })}
              />
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Invoice"
              description="It gets a real number from your own sequence once the account exists."
            />
            <div className="mt-md grid grid-cols-1 gap-md sm:grid-cols-2">
              <Select
                label="Currency"
                value={currency}
                error={errorFor("currency")}
                onChange={(event) => setCurrency(event.target.value)}
                options={CURRENCY_OPTIONS}
              />
              <Input
                type="date"
                label="Issue date"
                value={issueDate}
                error={errorFor("issueDate")}
                onChange={(event) => setIssueDate(event.target.value)}
              />
              <div className="flex flex-col gap-xxs">
                <Input
                  type="date"
                  label="Due date"
                  value={dueDate ?? ""}
                  error={errorFor("dueDate")}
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
                label="Your reference"
                value={reference}
                maxLength={120}
                hint="Their purchase order number, if they use one."
                onChange={(event) => setReference(event.target.value)}
              />
            </div>
          </Card>

          <Card padding="lg">
            <CardHeader
              title="Lines"
              description={`Quantity × unit price, less any discount, plus tax at the rate shown. Up to ${GUEST_MAX_LINES} lines here.`}
            />

            <div className="mt-md flex flex-col gap-md">
              {lines.map((line, index) => (
                /*
                 * A line is a stacked block, not a twelve-column row. The old
                 * row put Qty in one twelfth of a narrow form column — about
                 * 28px — so "100" rendered as "1(". Description takes the full
                 * width; the four figures sit in an even 2-up/4-up grid where the
                 * smallest cell is ~110px, wide enough for any quantity anyone
                 * types. Nothing here depends on the column being wide.
                 */
                <div
                  key={line.key}
                  className="flex flex-col gap-sm border-b border-hairline pb-md last:border-b-0 last:pb-0"
                >
                  <Input
                    label={index === 0 ? "Description" : undefined}
                    aria-label="Description"
                    placeholder={index === 0 ? "Website design — 20 hours" : undefined}
                    value={line.description}
                    error={errorFor(`lines.${index}.description`)}
                    onChange={(event) => updateLine(line.key, { description: event.target.value })}
                  />

                  <div className="grid grid-cols-2 gap-sm sm:grid-cols-4">
                    <Input
                      label={index === 0 ? "Qty" : undefined}
                      aria-label="Quantity"
                      inputMode="decimal"
                      value={line.quantity}
                      error={errorFor(`lines.${index}.quantity`)}
                      onChange={(event) => updateLine(line.key, { quantity: event.target.value })}
                    />
                    <Input
                      label={index === 0 ? "Unit price" : undefined}
                      aria-label="Unit price"
                      inputMode="decimal"
                      value={line.unitPrice}
                      error={errorFor(`lines.${index}.unitPrice`)}
                      onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })}
                    />
                    <Input
                      label={index === 0 ? "Disc %" : undefined}
                      aria-label="Discount percent"
                      inputMode="decimal"
                      value={line.discountPercent}
                      error={errorFor(`lines.${index}.discountPercent`)}
                      onChange={(event) =>
                        updateLine(line.key, { discountPercent: event.target.value })
                      }
                    />
                    <Input
                      label={index === 0 ? "Tax %" : undefined}
                      aria-label="Tax rate percent"
                      inputMode="decimal"
                      value={line.taxRatePercent}
                      error={errorFor(`lines.${index}.taxRatePercent`)}
                      onChange={(event) =>
                        updateLine(line.key, { taxRatePercent: event.target.value })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-sm">
                    <Checkbox
                      label="Also save this to my catalogue"
                      checked={line.saveToCatalogue}
                      onChange={(event) =>
                        updateLine(line.key, { saveToCatalogue: event.target.checked })
                      }
                    />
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

            {errorFor("lines") ? (
              <p role="alert" className="mt-sm text-caption-strong text-ink">
                <span aria-hidden="true">! </span>
                {errorFor("lines")}
              </p>
            ) : null}

            <div className="mt-md flex items-center gap-sm">
              <Button
                variant="secondary"
                size="compact"
                disabled={lines.length >= GUEST_MAX_LINES}
                onClick={() => setLines((current) => [...current, mintLine(blankLine())])}
              >
                Add a line
              </Button>
              {lines.length >= GUEST_MAX_LINES ? (
                <span className="text-caption text-ink-muted-48">
                  That is the limit here — an account has no limit.
                </span>
              ) : null}
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-lg">
            <Card>
              <CardHeader title="Notes" />
              <div className="mt-md">
                <Textarea
                  label="Notes shown on the invoice"
                  rows={4}
                  value={notes}
                  error={errorFor("notes")}
                  hint="Payment terms, bank details, a thank you."
                  onChange={(event) => setNotes(event.target.value)}
                />
              </div>
            </Card>

            <Card>
              <CardHeader title="Look" />
              <div className="mt-md flex flex-col gap-md">
                <TemplatePicker
                  value={layoutTemplateKey}
                  // Always a LAYOUT_TEMPLATES value; narrow it back to the draft enum.
                  onChange={(v) => setLayoutTemplateKey(v as GuestDraft["layoutTemplateKey"])}
                />
                <ThemePicker value={themeKey} onChange={setThemeKey} />
                <LogoUpload value={logo} onChange={setLogo} />
              </div>
            </Card>
          </div>

          {showErrors && Object.keys(errors).length > 0 ? (
            <p
              role="alert"
              className="rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
            >
              <span aria-hidden="true">! </span>
              Check the highlighted fields — the invoice cannot be produced until they are right.
            </p>
          ) : null}

          <AuthGate
            googleEnabled={googleEnabled}
            // From the *seller's* block, never the client's. `client.contactPerson`
            // is the person being billed; using it here would put the customer's
            // name on the account the visitor is creating for themselves.
            suggestedName={business.name}
            suggestedEmail={business.email}
            onBeforeOpen={() => {
              setShowErrors(true);
              if (Object.keys(errors).length > 0) return false;
              // The write is debounced; the next thing this click does is send
              // the visitor to another page, so the pending edit has to land now.
              store.flush();
              return true;
            }}
          />
        </fieldset>
      </div>

      <GuestPreview draft={store.draft} title="Invoice preview" compact={compactPreview} />
    </div>
  );
}
