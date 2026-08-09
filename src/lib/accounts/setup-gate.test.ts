import { describe, expect, it } from "vitest";

import { resolveSetupGate } from "./setup-gate";

/**
 * The permanent-lock requirement, as a unit test: once any account exists,
 * `resolveSetupGate` can *never* return `"create"` again, for any caller —
 * signed out, signed in as a team member, signed in as an accountant, or
 * even signed in as the owner. There is exactly one door back to account
 * creation (`anyUserExists === false`) and once it is false it stays false
 * for the lifetime of the database — `createOwnerAction` in
 * `./setup-actions.ts` is the transaction that makes that fact durable; this
 * test is the fact itself.
 */
describe("resolveSetupGate", () => {
  it("opens account creation only when the installation has no user at all", () => {
    expect(resolveSetupGate(false, null)).toBe("create");
  });

  it("never re-opens account creation once a user exists, for any caller", () => {
    expect(resolveSetupGate(true, null)).not.toBe("create");
    expect(resolveSetupGate(true, { role: "owner" })).not.toBe("create");
    expect(resolveSetupGate(true, { role: "team_member" })).not.toBe("create");
    expect(resolveSetupGate(true, { role: "accountant" })).not.toBe("create");
  });

  it("lets the signed-in owner continue the rest of the wizard", () => {
    expect(resolveSetupGate(true, { role: "owner" })).toBe("wizard");
  });

  it("locks out everyone else once an owner exists — a stranger gets no route back in", () => {
    expect(resolveSetupGate(true, null)).toBe("locked");
    expect(resolveSetupGate(true, { role: "team_member" })).toBe("locked");
    expect(resolveSetupGate(true, { role: "accountant" })).toBe("locked");
  });

  it("a fresh install with nobody signed in still offers create, never locked", () => {
    expect(resolveSetupGate(false, { role: "owner" })).toBe("create");
  });
});
