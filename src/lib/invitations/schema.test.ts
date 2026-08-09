import { describe, expect, it } from "vitest";

import { createInvitationSchema, USER_ROLES } from "./schema";

describe("USER_ROLES", () => {
  it("never includes owner — an email invitation cannot mint a second owner", () => {
    expect(USER_ROLES).not.toContain("owner");
    expect(USER_ROLES).toEqual(["team_member", "accountant"]);
  });
});

describe("createInvitationSchema", () => {
  it("accepts a minimal, valid invitation", () => {
    const result = createInvitationSchema.safeParse({
      email: "New.Hire@Example.com",
      role: "team_member",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      // Lower-cased, and the optional fields default to "" rather than being absent.
      expect(result.data.email).toBe("new.hire@example.com");
      expect(result.data.name).toBe("");
      expect(result.data.message).toBe("");
    }
  });

  it("rejects a role outside the invitable set, including owner", () => {
    expect(createInvitationSchema.safeParse({ email: "a@b.com", role: "owner" }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ email: "a@b.com", role: "nonsense" }).success).toBe(false);
  });

  it("rejects a malformed email", () => {
    expect(createInvitationSchema.safeParse({ email: "not-an-email", role: "accountant" }).success).toBe(
      false,
    );
  });
});
