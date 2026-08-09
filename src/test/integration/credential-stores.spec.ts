/**
 * The four Postgres-backed secret stores that replaced `.secrets/*.json`
 * files on Render's disposable filesystem — `smtp_credentials`,
 * `xero_credentials`, `xero_tokens`, `api_tokens` (`src/db/schema.ts`).
 *
 * These need the real database: `api_tokens` in particular is a multi-row
 * table whose entire safety property is a `business_id`-scoped query, which
 * a filesystem stub can't meaningfully exercise. Round-trip + isolation only
 * — the encrypt-at-rest math is unit-tested in `src/lib/api/secrets.ts`'s
 * own suite.
 */
import { describe, expect, it } from "vitest";

import { createApiToken, listApiTokens, revokeApiToken } from "@/lib/api/token-store";
import { clearStoredSmtpConfig, readStoredSmtpConfig, writeStoredSmtpConfig } from "@/lib/email/credential-store";
import {
  clearXeroCredentials,
  readXeroCredentials,
  writeXeroCredentials,
} from "@/lib/integrations/xero/credential-store";
import { clearXeroTokenSet, readXeroTokenSet, writeXeroTokenSet } from "@/lib/integrations/xero/token-store";

import { createBusiness } from "../support/fixtures";

describe("credential stores: tenant isolation and round-trip", () => {
  it("never lists or revokes an API token created for a different business", async () => {
    const businessA = (await createBusiness()).id;
    const businessB = (await createBusiness()).id;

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

    expect((await listApiTokens(businessA)).map((t) => t.id)).toEqual([tokenA.id]);
    expect((await listApiTokens(businessB)).map((t) => t.id)).toEqual([tokenB.id]);

    // Business A cannot revoke business B's token by id.
    expect(await revokeApiToken(tokenB.id, businessA)).toBe(false);
    expect((await listApiTokens(businessB)).find((t) => t.id === tokenB.id)?.revokedAt).toBeNull();

    // The owning business can revoke its own token.
    expect(await revokeApiToken(tokenB.id, businessB)).toBe(true);
  });

  it("round-trips SMTP credentials per business and clears them on delete", async () => {
    const businessA = (await createBusiness()).id;
    const businessB = (await createBusiness()).id;

    await writeStoredSmtpConfig(businessA, {
      host: "smtp.a.test",
      port: 587,
      secure: true,
      username: "a@a.test",
      password: "secret-a",
      allowInvalidCertificate: false,
    });
    await writeStoredSmtpConfig(businessB, {
      host: "smtp.b.test",
      port: 465,
      secure: true,
      username: "b@b.test",
      password: "secret-b",
      allowInvalidCertificate: false,
    });

    expect((await readStoredSmtpConfig(businessA))?.host).toBe("smtp.a.test");
    expect((await readStoredSmtpConfig(businessB))?.host).toBe("smtp.b.test");
    expect((await readStoredSmtpConfig(businessA))?.password).toBe("secret-a");

    await clearStoredSmtpConfig(businessA);
    expect(await readStoredSmtpConfig(businessA)).toBeNull();
    // Clearing one business's config must not touch the other's.
    expect((await readStoredSmtpConfig(businessB))?.host).toBe("smtp.b.test");
  });

  it("round-trips Xero app credentials and OAuth token sets per business", async () => {
    const businessA = (await createBusiness()).id;
    const businessB = (await createBusiness()).id;

    await writeXeroCredentials(businessA, { clientId: "client-a", clientSecret: "secret-a" });
    await writeXeroCredentials(businessB, { clientId: "client-b", clientSecret: "secret-b" });

    expect((await readXeroCredentials(businessA))?.clientSecret).toBe("secret-a");
    expect((await readXeroCredentials(businessB))?.clientSecret).toBe("secret-b");

    await clearXeroCredentials(businessA);
    expect(await readXeroCredentials(businessA)).toBeNull();
    expect((await readXeroCredentials(businessB))?.clientId).toBe("client-b");

    const tokenSet = {
      accessToken: "access-a",
      refreshToken: "refresh-a",
      expiresAt: Math.floor(Date.now() / 1000) + 1800,
      idToken: null,
      tenantId: "tenant-a",
      tenantName: "Tenant A",
      connectedAt: new Date().toISOString(),
    };
    await writeXeroTokenSet(businessA, tokenSet);
    expect((await readXeroTokenSet(businessA))?.accessToken).toBe("access-a");
    expect(await readXeroTokenSet(businessB)).toBeNull();

    await clearXeroTokenSet(businessA);
    expect(await readXeroTokenSet(businessA)).toBeNull();
  });
});
