import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * As `rows.test.ts`: proves the backup archive is gated on `export_data`
 * *before* any dataset query or filesystem read, not merely before the
 * response is returned.
 */

const state = vi.hoisted(() => ({
  requirePermission: vi.fn<(action: string) => Promise<unknown>>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/rbac", () => ({ requirePermission: state.requirePermission }));

const untouchable = new Proxy(
  {},
  {
    get(_target, property) {
      throw new Error(`${String(property)} was reached after export access should have been denied`);
    },
  },
);

vi.mock("@/db/client", () => ({ db: untouchable }));
vi.mock("@/lib/brand/storage", () => ({ readBrandFile: untouchable }));
vi.mock("@/lib/expenses/storage", () => ({ readReceiptFile: untouchable }));

afterEach(() => {
  vi.clearAllMocks();
});

describe("createBackupArchive", () => {
  it("rejects before touching the database or the filesystem when export_data is denied", async () => {
    state.requirePermission.mockRejectedValueOnce(new Error("Your account cannot export data."));

    const { createBackupArchive } = await import("./backup");

    await expect(createBackupArchive()).rejects.toThrow("Your account cannot export data.");
    expect(state.requirePermission).toHaveBeenCalledWith("export_data");
  });
});

describe("backupFilename", () => {
  it("is stable, sortable, and scoped to the day", async () => {
    const { backupFilename } = await import("./backup");
    expect(backupFilename(new Date("2026-04-14T23:59:00.000Z"))).toBe("bille-backup-2026-04-14.zip");
  });
});
