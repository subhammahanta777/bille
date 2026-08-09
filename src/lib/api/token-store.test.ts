import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `token-store.ts` (and the `secrets.ts` file-store it builds on) starts with
// `import "server-only"`, which throws outside a Next.js server. This is a
// plain filesystem test with no framework or DB dependency, so it stubs that
// one import rather than moving to the DB-backed integration suite for it.
vi.mock("server-only", () => ({}));

describe("API token store: tenant isolation", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "bille-api-tokens-"));
    process.env.API_SECRETS_DIR = dir;
  });

  afterEach(() => {
    delete process.env.API_SECRETS_DIR;
    rmSync(dir, { recursive: true, force: true });
  });

  it("never lists or revokes a token created for a different business", async () => {
    // Imported after API_SECRETS_DIR is set, so the module resolves the temp dir.
    const { createApiToken, listApiTokens, revokeApiToken } = await import("./token-store");

    const businessA = "11111111-1111-1111-1111-111111111111";
    const businessB = "22222222-2222-2222-2222-222222222222";

    const { record: tokenA } = await createApiToken({
      businessId: businessA,
      name: "Business A token",
      scopes: ["manage_clients"],
      createdByUserId: null,
      createdByName: null,
    });
    const { record: tokenB } = await createApiToken({
      businessId: businessB,
      name: "Business B token",
      scopes: ["manage_clients"],
      createdByUserId: null,
      createdByName: null,
    });

    const listedForA = await listApiTokens(businessA);
    expect(listedForA.map((t) => t.id)).toEqual([tokenA.id]);

    const listedForB = await listApiTokens(businessB);
    expect(listedForB.map((t) => t.id)).toEqual([tokenB.id]);

    // Business A cannot revoke business B's token by id.
    const crossTenantRevoke = await revokeApiToken(tokenB.id, businessA);
    expect(crossTenantRevoke).toBe(false);

    const stillListedForB = await listApiTokens(businessB);
    expect(stillListedForB.find((t) => t.id === tokenB.id)?.revokedAt).toBeNull();

    // The owning business can revoke its own token.
    const ownTenantRevoke = await revokeApiToken(tokenB.id, businessB);
    expect(ownTenantRevoke).toBe(true);
  });
});
