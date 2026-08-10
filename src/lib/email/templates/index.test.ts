import { describe, expect, it } from "vitest";

import type { EmailBrand } from "../types";
import { EmailTemplateError, TEMPLATE_CHOICES, TEMPLATE_REGISTRY, renderTemplate } from "./index";
import { FONT_STACK } from "./tokens";

const BRAND: EmailBrand = {
  businessName: "Acme Studio",
  appUrl: "https://app.example.invalid",
  supportEmail: "help@example.invalid",
  websiteUrl: "https://example.invalid",
  addressLines: ["221B Baker Street", "London"],
};

describe("template registry", () => {
  it("has one entry, one choice, and one sample per declared template name", () => {
    expect(Object.keys(TEMPLATE_REGISTRY).sort()).toEqual(
      [
        "verification",
        "invitation",
        "password_reset",
        "security_notice",
        "document_delivery",
        "payment_reminder",
        "recurring_generated",
      ].sort(),
    );
    expect(TEMPLATE_CHOICES).toHaveLength(7);
  });

  it.each(TEMPLATE_CHOICES.map((choice) => choice.value))(
    "renders %s with its own sample data: a non-empty subject, a self-contained HTML document, and a plain-text alternative",
    (name) => {
      const entry = TEMPLATE_REGISTRY[name];
      const rendered = renderTemplate(name, BRAND, entry.sample());

      expect(rendered.subject.length).toBeGreaterThan(0);
      expect(rendered.subject).not.toMatch(/undefined|\[object Object\]/);

      // Table-based, inlined-style shell — the constraints in templates/layout.ts.
      expect(rendered.html).toContain("<!DOCTYPE html");
      expect(rendered.html).toContain('<table role="presentation"');
      expect(rendered.html).not.toContain("undefined");
      expect(rendered.html).toContain(BRAND.businessName);

      // FONT_STACK is interpolated into double-quoted style="" attributes; a
      // double quote inside it truncates the attribute and drops the font.
      expect(FONT_STACK).not.toContain('"');
      expect(rendered.html).toContain(`font-family:${FONT_STACK}`);

      // The plain-text alternative is written prose, not a tag strip: no angle brackets.
      expect(rendered.text).not.toMatch(/[<>]/);
      expect(rendered.text.length).toBeGreaterThan(0);
    },
  );

  it("escapes a client-supplied name so it cannot inject markup into the HTML body", () => {
    const rendered = renderTemplate("document_delivery", BRAND, {
      documentTypeLabel: "Invoice",
      documentNumber: "INV-1",
      clientName: '<img src=x onerror=alert(1)>Smith & Sons',
      issueDate: "2026-01-01",
      total: { amount: 1000, currency: "GBP" },
      amountDue: { amount: 1000, currency: "GBP" },
    });

    expect(rendered.html).not.toContain("<img src=x");
    expect(rendered.html).toContain("&lt;img src=x");
    expect(rendered.html).toContain("Smith &amp; Sons");
  });

  it("refuses a javascript: URL rather than rendering it into an href", () => {
    const rendered = renderTemplate("password_reset", BRAND, {
      resetUrl: "javascript:alert(1)",
    });
    expect(rendered.html).not.toContain('href="javascript:');
  });

  it("renders money through the money engine's own formatter, never a raw number", () => {
    const rendered = renderTemplate("payment_reminder", BRAND, {
      documentTypeLabel: "Invoice",
      documentNumber: "INV-9",
      clientName: "Test Client",
      dueDate: "2026-01-01",
      amountDue: { amount: 144000, currency: "GBP" },
      daysOverdue: 3,
    });
    expect(rendered.html).toContain("£1,440.00");
    expect(rendered.text).toContain("£1,440.00");
  });

  it("rejects invalid data at the boundary with a readable message instead of rendering it", () => {
    expect(() => renderTemplate("verification", BRAND, { verifyUrl: "" })).toThrow(EmailTemplateError);
    expect(() => renderTemplate("verification", BRAND, { verifyUrl: "" })).toThrow(/verifyUrl/);
  });

  it("rejects money that is not an integer minor-unit amount", () => {
    expect(() =>
      renderTemplate("document_delivery", BRAND, {
        documentTypeLabel: "Invoice",
        documentNumber: "INV-1",
        clientName: "Test Client",
        issueDate: "2026-01-01",
        total: { amount: 10.5, currency: "GBP" },
        amountDue: { amount: 10.5, currency: "GBP" },
      }),
    ).toThrow(EmailTemplateError);
  });
});
