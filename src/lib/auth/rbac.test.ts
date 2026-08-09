import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The one thing that must never regress: a resource whose `business_id`
 * doesn't match the caller's session reads as *not found*, not merely
 * *forbidden* — see the module comment on `ResourceNotFoundError`. Mocks
 * `./session` so this runs with no cookie jar and no database.
 */

const state = vi.hoisted(() => ({
  currentBusinessId: vi.fn<() => Promise<string | null>>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("./session", () => ({
  currentBusinessId: state.currentBusinessId,
  getCurrentUser: vi.fn(),
  getSession: vi.fn(),
}));

import { ResourceNotFoundError, assertOwnedByCurrentBusiness, isResourceNotFoundError } from "./rbac";

afterEach(() => {
  vi.clearAllMocks();
});

describe("assertOwnedByCurrentBusiness", () => {
  it("passes silently when the resource belongs to the caller's business", async () => {
    state.currentBusinessId.mockResolvedValue("biz-1");
    await expect(assertOwnedByCurrentBusiness("biz-1")).resolves.toBeUndefined();
  });

  it("throws a 404-shaped error, not a 403, on a cross-tenant resource", async () => {
    state.currentBusinessId.mockResolvedValue("biz-1");
    const error = await assertOwnedByCurrentBusiness("biz-2").catch((e: unknown) => e);
    expect(isResourceNotFoundError(error)).toBe(true);
    expect((error as ResourceNotFoundError).status).toBe(404);
  });

  it("throws the same way when nobody is signed in at all", async () => {
    state.currentBusinessId.mockResolvedValue(null);
    await expect(assertOwnedByCurrentBusiness("biz-1")).rejects.toSatisfy(isResourceNotFoundError);
  });
});
