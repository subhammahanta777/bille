import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { fromMajor } from "@/lib/money/money";

import { Button, buttonClasses } from "./button";
import { Card } from "./card";
import { Checkbox } from "./checkbox";
import { EmptyState } from "./empty-state";
import { Input } from "./input";
import { MoneyText } from "./money-text";
import { PageHeader } from "./page-header";
import { Select } from "./select";
import { DOCUMENT_STATUSES, StatusPill } from "./status-pill";
import { TBody, TCell, TH, THead, TRow, Table } from "./table";
import { textLinkClasses } from "./text-link";
import { Textarea } from "./textarea";

/**
 * Smoke tests for the design-system primitives. These assert the rules the
 * system cannot afford to lose silently — the press micro-interaction, the
 * focus ring, the radius grammar, tabular figures on money, and the absence of
 * shadows and raw hex — rather than snapshotting markup.
 */
describe("Button", () => {
  it("renders every variant with the press and focus contract", () => {
    const variants = [
      "primary",
      "secondary",
      "darkUtility",
      "pearl",
      "storeHero",
      "iconCircular",
    ] as const;

    for (const variant of variants) {
      const classes = buttonClasses({ variant });
      expect(classes, variant).toContain("active:scale-95");
      expect(classes, variant).toContain("focus-visible:outline-primary-focus");
      expect(classes, variant).not.toContain("shadow");
    }
  });

  it("keeps the radius grammar unmixed", () => {
    expect(buttonClasses({ variant: "primary" })).toContain("rounded-pill");
    expect(buttonClasses({ variant: "secondary" })).toContain("rounded-pill");
    expect(buttonClasses({ variant: "storeHero" })).toContain("rounded-pill");
    expect(buttonClasses({ variant: "darkUtility" })).toContain("rounded-sm");
    expect(buttonClasses({ variant: "pearl" })).toContain("rounded-md");
    expect(buttonClasses({ variant: "iconCircular" })).toContain("rounded-full");
  });

  it("uses Action Blue for the primary fill and nothing else for secondary", () => {
    expect(buttonClasses({ variant: "primary" })).toContain("bg-primary");
    expect(buttonClasses({ variant: "secondary" })).toContain("border-primary");
  });

  it("defaults to type=button so it never submits a form by accident", () => {
    expect(renderToStaticMarkup(<Button>Save</Button>)).toContain('type="button"');
  });

  it("renders onto a child element with asChild", () => {
    const html = renderToStaticMarkup(
      <Button asChild variant="darkUtility">
        <span data-testid="child">Download</span>
      </Button>,
    );
    expect(html).toContain("<span");
    expect(html).toContain("rounded-sm");
    expect(html).not.toContain("<button");
  });
});

describe("TextLink", () => {
  it("switches to Sky Link Blue only on dark surfaces", () => {
    expect(textLinkClasses({ tone: "light" })).toContain("text-primary");
    expect(textLinkClasses({ tone: "dark" })).toContain("text-primary-on-dark");
    expect(textLinkClasses({ tone: "light" })).not.toContain("text-primary-on-dark");
  });
});

describe("Card", () => {
  it("is a hairline-bordered 18px card with no shadow", () => {
    const html = renderToStaticMarkup(<Card>Body</Card>);
    expect(html).toContain("rounded-lg");
    expect(html).toContain("border-hairline");
    expect(html).toContain("bg-canvas");
    expect(html).not.toContain("shadow");
  });
});

describe("form controls", () => {
  it("associates label, hint and control", () => {
    const html = renderToStaticMarkup(
      <Input label="Invoice number" hint="Continues the existing sequence" />,
    );
    expect(html).toMatch(/<label[^>]+for="([^"]+)"/);
    expect(html).toContain("aria-describedby");
    expect(html).toContain("rounded-sm");
  });

  it("uses the pill grammar for the search variant", () => {
    const html = renderToStaticMarkup(<Input variant="search" aria-label="Search" />);
    expect(html).toContain("rounded-pill");
    expect(html).toContain("h-11");
  });

  it("escalates to an ink border and aria-invalid on error", () => {
    const html = renderToStaticMarkup(<Input label="Email" error="Enter an email address" />);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("border-ink");
    expect(html).toContain("Enter an email address");
  });

  it("wires error state through Textarea, Select and Checkbox too", () => {
    expect(renderToStaticMarkup(<Textarea label="Notes" error="Too long" />)).toContain(
      'aria-invalid="true"',
    );
    expect(
      renderToStaticMarkup(
        <Select label="Client" error="Required" options={[{ value: "1", label: "Acme" }]} />,
      ),
    ).toContain('aria-invalid="true"');
    expect(renderToStaticMarkup(<Checkbox label="Send copy" error="Required" />)).toContain(
      'aria-invalid="true"',
    );
  });

  it("renders select options and placeholder", () => {
    const html = renderToStaticMarkup(
      <Select
        label="Currency"
        placeholder="Choose"
        options={[
          { value: "GBP", label: "Pound sterling" },
          { value: "EUR", label: "Euro" },
        ]}
      />,
    );
    expect(html).toContain('value="GBP"');
    expect(html).toContain("Choose");
  });
});

describe("Table", () => {
  it("right-aligns numeric cells with tabular figures", () => {
    const html = renderToStaticMarkup(
      <Table>
        <THead>
          <TRow>
            <TH>Client</TH>
            <TH numeric>Total</TH>
          </TRow>
        </THead>
        <TBody>
          <TRow>
            <TCell rowHeader>Acme</TCell>
            <TCell numeric>
              <MoneyText value={fromMajor("1234.50", "GBP")} />
            </TCell>
          </TRow>
        </TBody>
      </Table>,
    );

    expect(html).toContain('scope="col"');
    expect(html).toContain('scope="row"');
    expect(html).toContain("text-right");
    expect(html).toContain("tabular-nums");
    expect(html).toContain("border-hairline");
  });
});

describe("MoneyText", () => {
  it("formats through the money engine and sets tabular figures", () => {
    const html = renderToStaticMarkup(<MoneyText value={fromMajor("1234.50", "GBP")} />);
    expect(html).toContain("tabular-nums");
    expect(html).toContain("1,234.50");
    expect(html).toContain('data-currency="GBP"');
  });

  it("renders negatives in parentheses when accounting is set", () => {
    const html = renderToStaticMarkup(
      <MoneyText value={fromMajor("-40.00", "GBP")} accounting />,
    );
    expect(html).toMatch(/\(.*40\.00.*\)/);
    expect(html).not.toContain("-£");
  });
});

describe("StatusPill", () => {
  it("covers every document status with a label and no new accent colour", () => {
    for (const status of DOCUMENT_STATUSES) {
      const html = renderToStaticMarkup(<StatusPill status={status} />);
      expect(html, status).toContain("rounded-pill");
      // Action Blue is reserved for interaction; status never uses it.
      expect(html, status).not.toContain("bg-primary");
      expect(html, status).not.toContain("text-primary");
    }
  });

  it("inverts to an ink fill for overdue, the one attention state", () => {
    expect(renderToStaticMarkup(<StatusPill status="overdue" />)).toContain("bg-ink");
    expect(renderToStaticMarkup(<StatusPill status="paid" />)).not.toContain("bg-ink ");
  });
});

describe("layout primitives", () => {
  it("PageHeader renders title, subtitle and action slot", () => {
    const html = renderToStaticMarkup(
      <PageHeader title="Invoices" subtitle="Everything issued this year" action={<Button>New</Button>} />,
    );
    expect(html).toContain("text-display-md");
    expect(html).toContain("text-lead");
    expect(html).toContain("Everything issued this year");
    expect(html).toContain("New");
  });

  it("EmptyState renders its call to action", () => {
    const html = renderToStaticMarkup(
      <EmptyState title="No invoices yet" description="Issue your first one." action={<Button>New invoice</Button>} />,
    );
    expect(html).toContain("No invoices yet");
    expect(html).toContain("New invoice");
    expect(html).not.toContain("shadow");
  });
});

describe("no raw hex anywhere in the primitives", () => {
  it("holds for every rendered primitive", () => {
    const html = [
      renderToStaticMarkup(<Button>A</Button>),
      renderToStaticMarkup(<Card>B</Card>),
      renderToStaticMarkup(<StatusPill status="unpaid" />),
      renderToStaticMarkup(<MoneyText value={fromMajor("1.00", "GBP")} />),
    ].join("");
    expect(html).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
