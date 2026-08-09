import { describe, expect, it } from "vitest";

import { resolveSetupGate } from "./setup-gate";

/**
 * Multi-tenant self-serve signup: `resolveSetupGate` never locks account
 * creation out, for any caller — the only thing that changes the answer is
 * whether *this* request is signed in as an owner (continuing/revisiting
 * their own business's wizard) or not (a fresh signup, regardless of how
 * many other businesses already exist). Per-email uniqueness is enforced
 * elsewhere, in `createOwnerAction` (`./setup-actions.ts`), not here.
 */
describe("resolveSetupGate", () => {
  it("offers account creation when nobody is signed in", () => {
    expect(resolveSetupGate(null)).toBe("create");
  });

  it("offers account creation to a signed-in non-owner too — signup is never locked", () => {
    expect(resolveSetupGate({ role: "team_member" })).toBe("create");
    expect(resolveSetupGate({ role: "accountant" })).toBe("create");
  });

  it("sends a signed-in owner into the wizard, to continue or revisit their own business", () => {
    expect(resolveSetupGate({ role: "owner" })).toBe("wizard");
  });
});
