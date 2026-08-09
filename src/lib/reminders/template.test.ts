import { describe, expect, it } from "vitest";

import { renderTemplateString } from "./template";

describe("renderTemplateString", () => {
  it("substitutes every known token", () => {
    const result = renderTemplateString(
      "Hello {{clientContact}}, {{number}} for {{total}} is due {{dueDate}}.",
      { clientContact: "Jamie", number: "INV-26-004", total: "£1,200.00", dueDate: "12 Aug 2026" },
    );
    expect(result).toBe("Hello Jamie, INV-26-004 for £1,200.00 is due 12 Aug 2026.");
  });

  it("leaves an unrecognised token untouched rather than blanking it", () => {
    expect(renderTemplateString("Hi {{clientContact}}, ref {{poNumber}}.", { clientContact: "Jamie" })).toBe(
      "Hi Jamie, ref {{poNumber}}.",
    );
  });

  it("tolerates whitespace inside the braces", () => {
    expect(renderTemplateString("{{ businessName }}", { businessName: "Rowe Studio" })).toBe("Rowe Studio");
  });

  it("is a no-op on a template with no tokens", () => {
    expect(renderTemplateString("Thanks for your business.", {})).toBe("Thanks for your business.");
  });
});
