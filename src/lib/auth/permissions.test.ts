import { describe, expect, it } from "vitest";

import {
  PERMISSION_ACTIONS,
  ROLE_MATRIX,
  can,
  canAll,
  hasRole,
  permissionSet,
  type PermissionAction,
  type PermissionSubject,
} from "./permissions";
import type { UserPermissions, UserRole } from "@/db/schema";

const subject = (role: UserRole, permissions?: UserPermissions | null): PermissionSubject => ({
  role,
  permissions: permissions ?? null,
  isActive: true,
});

const owner = subject("owner");
const member = subject("team_member");
const accountant = subject("accountant");

/**
 * The matrix, spelled out as data rather than as assertions derived from the
 * implementation — a test that recomputes `ROLE_MATRIX` would pass for any
 * matrix at all. Each row is [action, owner, team_member, accountant].
 */
const EXPECTED: ReadonlyArray<[PermissionAction, boolean, boolean, boolean]> = [
  ["view_document", true, true, true],
  ["create_document", true, true, false],
  ["edit_document", true, true, false],
  ["delete_document", true, false, false],
  ["send_document", true, true, false],
  ["manage_clients", true, true, false],
  ["manage_products", true, true, false],
  ["manage_expenses", true, true, false],
  ["manage_payments", true, false, false],
  ["view_financials", true, true, true],
  ["export_data", true, false, true],
  ["manage_settings", true, false, false],
  ["manage_tax_settings", true, false, false],
  ["manage_payment_settings", true, false, false],
  ["manage_branding", true, false, false],
  ["manage_team", true, false, false],
];

describe("can() — role matrix", () => {
  it("covers every declared action exactly once", () => {
    expect(EXPECTED.map(([action]) => action).sort()).toEqual([...PERMISSION_ACTIONS].sort());
    expect(new Set(EXPECTED.map(([action]) => action)).size).toBe(PERMISSION_ACTIONS.length);
  });

  it.each(EXPECTED)("%s", (action, forOwner, forMember, forAccountant) => {
    expect(can(owner, action)).toBe(forOwner);
    expect(can(member, action)).toBe(forMember);
    expect(can(accountant, action)).toBe(forAccountant);
  });

  it("gives the owner everything", () => {
    for (const action of PERMISSION_ACTIONS) {
      expect(ROLE_MATRIX.owner[action]).toBe(true);
    }
  });

  it("keeps the accountant read-only apart from exports", () => {
    const allowed = PERMISSION_ACTIONS.filter((action) => can(accountant, action));
    expect(allowed).toEqual(["view_document", "view_financials", "export_data"]);
  });

  it("lets a team member create documents but not touch tax or payment settings", () => {
    expect(can(member, "create_document")).toBe(true);
    expect(can(member, "manage_tax_settings")).toBe(false);
    expect(can(member, "manage_payment_settings")).toBe(false);
    expect(can(member, "manage_team")).toBe(false);
  });
});

describe("can() — per-user overrides", () => {
  it("widens a team member where the schema exposes a key", () => {
    const trusted = subject("team_member", { documentsDelete: true, exportsRun: true });
    expect(can(trusted, "delete_document")).toBe(true);
    expect(can(trusted, "export_data")).toBe(true);
  });

  it("narrows a team member", () => {
    const restricted = subject("team_member", { documentsCreate: false, clientsManage: false });
    expect(can(restricted, "create_document")).toBe(false);
    expect(can(restricted, "manage_clients")).toBe(false);
    // Untouched keys keep the role default.
    expect(can(restricted, "edit_document")).toBe(true);
  });

  it("never grants owner-reserved actions, whatever the overrides say", () => {
    const overreaching = subject("team_member", {
      settingsManage: true,
      taxSettingsManage: true,
      themesManage: true,
    });
    expect(can(overreaching, "manage_team")).toBe(false);
    expect(can(overreaching, "manage_payment_settings")).toBe(false);
    // taxSettingsManage is deny-only: it cannot open the door either.
    expect(can(overreaching, "manage_tax_settings")).toBe(false);
    // …but the keys that *are* grantable still work.
    expect(can(overreaching, "manage_settings")).toBe(true);
    expect(can(overreaching, "manage_branding")).toBe(true);
  });

  it("ignores overrides on the owner and the accountant", () => {
    const oddOwner = subject("owner", { documentsDelete: false, exportsRun: false });
    expect(can(oddOwner, "delete_document")).toBe(true);
    expect(can(oddOwner, "export_data")).toBe(true);

    const oddAccountant = subject("accountant", { documentsCreate: true, settingsManage: true });
    expect(can(oddAccountant, "create_document")).toBe(false);
    expect(can(oddAccountant, "manage_settings")).toBe(false);
  });
});

describe("can() — edge cases", () => {
  it("denies everything to a null or undefined subject", () => {
    for (const action of PERMISSION_ACTIONS) {
      expect(can(null, action)).toBe(false);
      expect(can(undefined, action)).toBe(false);
    }
  });

  it("denies everything to a deactivated user, including the owner", () => {
    const suspended = { role: "owner" as const, permissions: null, isActive: false };
    for (const action of PERMISSION_ACTIONS) {
      expect(can(suspended, action)).toBe(false);
    }
  });

  it("treats an absent isActive flag as active", () => {
    expect(can({ role: "owner" }, "manage_team")).toBe(true);
  });

  it("rejects a role that is not in the matrix", () => {
    const bogus = { role: "superuser" as unknown as UserRole };
    expect(can(bogus, "view_document")).toBe(false);
  });
});

describe("canAll / permissionSet / hasRole", () => {
  it("canAll requires every action", () => {
    expect(canAll(member, ["create_document", "edit_document"])).toBe(true);
    expect(canAll(member, ["create_document", "delete_document"])).toBe(false);
    expect(canAll(accountant, [])).toBe(true);
  });

  it("permissionSet mirrors can() for every action", () => {
    const resolved = permissionSet(member);
    for (const action of PERMISSION_ACTIONS) {
      expect(resolved[action]).toBe(can(member, action));
    }
  });

  it("hasRole matches only listed roles and respects deactivation", () => {
    expect(hasRole(owner, ["owner"])).toBe(true);
    expect(hasRole(member, ["owner"])).toBe(false);
    expect(hasRole(member, ["owner", "team_member"])).toBe(true);
    expect(hasRole({ role: "owner", isActive: false }, ["owner"])).toBe(false);
    expect(hasRole(null, ["owner"])).toBe(false);
  });
});
