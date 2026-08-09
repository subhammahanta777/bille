import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Proves the RBAC rule "accountants may export, team members may not export
 * financial data" (§6) is enforced *at the data layer* — inside `rows.ts`,
 * before a query ever runs — rather than only in a screen's visibility logic.
 *
 * `rows.ts` opens with `import "server-only"`, so it (and the real
 * `@/lib/auth/rbac`, which does the same) cannot be imported directly by the
 * default unit suite — see `src/test/support/stubs/server-only.ts`, which the
 * *integration* config swaps in for exactly this reason. This file does the
 * same substitution locally with `vi.mock`, then asserts on the one thing
 * that matters: when the permission check rejects, `@/db/client` is never
 * touched at all.
 */

const state = vi.hoisted(() => ({
  requirePermission: vi.fn<(action: string) => Promise<unknown>>(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/auth/rbac", () => ({
  requirePermission: state.requirePermission,
}));

/**
 * Touching *any* property throws — the sharpest possible proof that a denied
 * caller never reaches the database, not even to build a query it never runs.
 */
const untouchableDb = new Proxy(
  {},
  {
    get(_target, property) {
      throw new Error(`db.${String(property)} was called after export access should have been denied`);
    },
  },
);

vi.mock("@/db/client", () => ({ db: untouchableDb }));

afterEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

class FakeAuthorizationError extends Error {}

describe("export row generators — RBAC at the data layer", () => {
  const generatorNames = [
    "clientRows",
    "productRows",
    "documentRows",
    "lineItemRows",
    "paymentRows",
    "expenseRows",
    "themeRows",
    "brandAssetRows",
    "attachmentRows",
    "recurringRows",
    "recurringLineRows",
    "numberingRows",
    "userRows",
    "auditRows",
  ] as const;

  it.each(generatorNames)(
    "%s rejects before any database call when export_data is denied",
    async (name) => {
      state.requirePermission.mockRejectedValueOnce(
        new FakeAuthorizationError("Your account cannot export data."),
      );

      const rows = await import("./rows");
      const generator = rows[name]();

      await expect(generator.next()).rejects.toThrow("Your account cannot export data.");
      expect(state.requirePermission).toHaveBeenCalledWith("export_data");
      expect(state.requirePermission).toHaveBeenCalledTimes(1);
    },
  );

  it("checks permission exactly once per generator, and before the first page is requested", async () => {
    state.requirePermission.mockRejectedValueOnce(new FakeAuthorizationError("denied"));

    const { productRows } = await import("./rows");
    const generator = productRows();

    // The guard has not run yet — generators are lazy until `.next()`.
    expect(state.requirePermission).not.toHaveBeenCalled();

    await expect(generator.next()).rejects.toThrow("denied");
    expect(state.requirePermission).toHaveBeenCalledTimes(1);
  });
});

describe("export row generators — permitted access reaches the database", () => {
  it("yields mapped rows once export_data is granted", async () => {
    state.requirePermission.mockResolvedValueOnce({
      role: "accountant",
      businessId: "99999999-9999-9999-9999-999999999999",
    });

    const now = new Date("2026-01-01T00:00:00.000Z");
    const page = [
      {
        id: "11111111-1111-1111-1111-111111111111",
        companyName: "Acme, Inc.",
        contactPerson: null,
        email: null,
        phone: null,
        website: null,
        billingAddressLine1: null,
        billingAddressLine2: null,
        billingCity: null,
        billingRegion: null,
        billingPostalCode: null,
        billingCountry: null,
        taxNumber: null,
        registrationNumber: null,
        currency: "GBP",
        defaultPaymentTermsDays: null,
        brandAssetId: null,
        notes: null,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      },
    ];

    // A chain that answers `select().from().orderBy().limit().offset()` with
    // one page, then an empty page — exactly what `paginate()` needs to stop.
    let call = 0;
    const chain = {
      select: () => chain,
      from: () => chain,
      leftJoin: () => chain,
      innerJoin: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      offset: () => chain,
      then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
        const result = call === 0 ? page : [];
        call += 1;
        return Promise.resolve(result).then(resolve, reject);
      },
    };

    vi.doMock("@/db/client", () => ({ db: { select: () => chain } }));
    vi.resetModules();

    const { clientRows } = await import("./rows");
    const rows: unknown[] = [];
    for await (const row of clientRows()) rows.push(row);

    expect(rows).toEqual([
      expect.objectContaining({ id: page[0]!.id, company_name: "Acme, Inc." }),
    ]);
  });
});
