import { describe, expect, it } from "vitest";

import {
  changeOwnPasswordSchema,
  createOwnerSchema,
  emailField,
  requestEmailChangeSchema,
  requestPasswordResetSchema,
  setPasswordSchema,
} from "./schema";

describe("emailField", () => {
  it("lower-cases and trims", () => {
    const result = emailField.parse("  Owner@Example.COM  ");
    expect(result).toBe("owner@example.com");
  });

  it("rejects a malformed address", () => {
    expect(emailField.safeParse("not-an-email").success).toBe(false);
  });
});

describe("createOwnerSchema", () => {
  const base = {
    name: "Alex Rowe",
    email: "alex@example.com",
    password: "correct-horse-battery",
    confirmPassword: "correct-horse-battery",
  };

  it("accepts a matching pair with a long-enough password", () => {
    expect(createOwnerSchema.safeParse(base).success).toBe(true);
  });

  it("rejects mismatched passwords, attached to confirmPassword", () => {
    const result = createOwnerSchema.safeParse({ ...base, confirmPassword: "something-else" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(["confirmPassword"]);
    }
  });

  it("rejects a password under 12 characters", () => {
    const result = createOwnerSchema.safeParse({ ...base, password: "short", confirmPassword: "short" });
    expect(result.success).toBe(false);
  });

  it("requires a name", () => {
    expect(createOwnerSchema.safeParse({ ...base, name: "" }).success).toBe(false);
  });
});

describe("setPasswordSchema", () => {
  it("requires a non-empty token and matching passwords", () => {
    expect(
      setPasswordSchema.safeParse({
        token: "x".repeat(43),
        password: "correct-horse-battery",
        confirmPassword: "correct-horse-battery",
      }).success,
    ).toBe(true);

    expect(
      setPasswordSchema.safeParse({
        token: "",
        password: "correct-horse-battery",
        confirmPassword: "correct-horse-battery",
      }).success,
    ).toBe(false);
  });
});

describe("requestPasswordResetSchema / requestEmailChangeSchema", () => {
  it("both go through the same email validation", () => {
    expect(requestPasswordResetSchema.safeParse({ email: "a@b.com" }).success).toBe(true);
    expect(requestPasswordResetSchema.safeParse({ email: "nope" }).success).toBe(false);
    expect(requestEmailChangeSchema.safeParse({ newEmail: "a@b.com" }).success).toBe(true);
    expect(requestEmailChangeSchema.safeParse({ newEmail: "nope" }).success).toBe(false);
  });
});

describe("changeOwnPasswordSchema", () => {
  it("requires the current password and matching new ones", () => {
    expect(
      changeOwnPasswordSchema.safeParse({
        currentPassword: "old-password-value",
        newPassword: "correct-horse-battery",
        confirmPassword: "correct-horse-battery",
      }).success,
    ).toBe(true);

    expect(
      changeOwnPasswordSchema.safeParse({
        currentPassword: "",
        newPassword: "correct-horse-battery",
        confirmPassword: "correct-horse-battery",
      }).success,
    ).toBe(false);
  });
});
