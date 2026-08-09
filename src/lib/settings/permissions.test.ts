import { describe, expect, it } from "vitest";

import type { PermissionSubject } from "@/lib/auth/permissions";

import {
  canManageSettingsDomain,
  OWNER_ONLY_SETTINGS_DOMAINS,
  SETTINGS_DOMAINS,
} from "./permissions";

/**
 * §3's worked example of the team-member role is "the ability to create
 * documents but not change tax or payment settings", and §5 splits the
 * settings area into the domains this file maps to permissions. This test
 * pins that specific rule at the settings layer — the layer `./access.ts`'s
 * guards (and therefore every Server Action in `./actions.ts`) actually
 * consult — rather than trusting that the underlying role matrix alone is
 * enough. If `SETTINGS_DOMAIN_PERMISSION` ever pointed "payments" or "tax" at
 * a grantable action, this is what would catch it.
 */

const owner: PermissionSubject = { role: "owner", isActive: true };
const teamMember: PermissionSubject = { role: "team_member", isActive: true };

describe("canManageSettingsDomain", () => {
  it("refuses a team member on payments and tax", () => {
    expect(canManageSettingsDomain(teamMember, "payments")).toBe(false);
    expect(canManageSettingsDomain(teamMember, "tax")).toBe(false);
  });

  it("cannot be unlocked for a team member by any per-user override", () => {
    const overreaching: PermissionSubject = {
      role: "team_member",
      isActive: true,
      permissions: {
        settingsManage: true,
        taxSettingsManage: true,
        paymentsManage: true,
      } as never,
    };
    expect(canManageSettingsDomain(overreaching, "payments")).toBe(false);
    expect(canManageSettingsDomain(overreaching, "tax")).toBe(false);
  });

  it("still lets the owner manage every domain", () => {
    for (const domain of SETTINGS_DOMAINS) {
      expect(canManageSettingsDomain(owner, domain)).toBe(true);
    }
  });

  it("denies a signed-out subject everywhere", () => {
    for (const domain of SETTINGS_DOMAINS) {
      expect(canManageSettingsDomain(null, domain)).toBe(false);
      expect(canManageSettingsDomain(undefined, domain)).toBe(false);
    }
  });

  it("lists payments and tax as the domains a team member can never be granted", () => {
    expect([...OWNER_ONLY_SETTINGS_DOMAINS].sort()).toEqual(["payments", "tax"]);
    for (const domain of OWNER_ONLY_SETTINGS_DOMAINS) {
      expect(canManageSettingsDomain(teamMember, domain)).toBe(false);
    }
  });
});
