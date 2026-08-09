import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  values: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: vi.fn(() => { throw new Error("outside request scope"); }) }));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: state.getCurrentUser }));
vi.mock("@/lib/auth/rbac", () => ({ requirePermission: vi.fn() }));
vi.mock("@/db/client", () => ({
  db: { insert: vi.fn(() => ({ values: state.values })) },
}));

describe("audit logging outside a request", () => {
  it("does not read cookies when a worker supplies an explicit null actor", async () => {
    state.values.mockResolvedValue(undefined);
    const { record } = await import("./log");

    await record({
      businessId: "11111111-1111-1111-1111-111111111111",
      entityType: "documents",
      entityId: "22222222-2222-2222-2222-222222222222",
      userId: null,
      action: "sent",
    });

    expect(state.getCurrentUser).not.toHaveBeenCalled();
    expect(state.values).toHaveBeenCalledWith(expect.objectContaining({ userId: null }));
  });
});
