import { describe, expect, it } from "vitest";

import { API_SCOPES, API_SCOPE_LABELS, isApiScope } from "./scopes";

describe("API scope vocabulary", () => {
  it("every scope has a label, and nothing outside the list is a scope", () => {
    for (const scope of API_SCOPES) {
      expect(isApiScope(scope)).toBe(true);
      expect(API_SCOPE_LABELS[scope]).toBeTruthy();
    }
    expect(isApiScope("manage_team")).toBe(false); // owner-only surface, never a token scope
    expect(isApiScope("delete_document")).toBe(false); // deliberately not offered over the API
    expect(isApiScope(123)).toBe(false);
  });
});
