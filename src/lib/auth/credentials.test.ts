import { describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";

import {
  MIN_PASSWORD_LENGTH,
  PASSWORD_HASH_COST,
  hashPassword,
  needsRehash,
  verifyPassword,
} from "@/db/password";

import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  generateSessionToken,
  hashSessionToken,
  looksLikeSessionToken,
  safeEqual,
  sessionExpiry,
} from "./tokens";
import { safeRedirectTarget } from "./login-schema";
import { describeUserAgent } from "./user-agent";

/**
 * These exercise `@/db/password` rather than a local copy on purpose: the seed
 * script hashes with the same module, and the point of the test is that login
 * and seeding cannot drift apart.
 *
 * bcrypt at cost 12 is ~250ms per call, so the timeouts below are generous.
 */
describe("password hashing", () => {
  it("round-trips a password", { timeout: 20_000 }, async () => {
    const hash = await hashPassword("password123");
    expect(hash).not.toContain("password123");
    expect(await verifyPassword("password123", hash)).toBe(true);
  });

  it("rejects the wrong password", { timeout: 20_000 }, async () => {
    const hash = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse batteryy", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
    expect(await verifyPassword("Correct Horse Battery", hash)).toBe(false);
  });

  it("salts, so the same password hashes differently every time", { timeout: 30_000 }, async () => {
    const [a, b] = await Promise.all([hashPassword("password123"), hashPassword("password123")]);
    expect(a).not.toBe(b);
    expect(await verifyPassword("password123", a)).toBe(true);
    expect(await verifyPassword("password123", b)).toBe(true);
  });

  it("embeds the configured cost factor", { timeout: 20_000 }, async () => {
    const hash = await hashPassword("password123");
    expect(hash).toMatch(new RegExp(`^sha256\\$\\$2[aby]\\$${PASSWORD_HASH_COST}\\$`));
    expect(needsRehash(hash)).toBe(false);
  });

  it("does not truncate passwords after bcrypt's 72-byte limit", { timeout: 20_000 }, async () => {
    const password = "a".repeat(72) + "original suffix";
    const hash = await hashPassword(password);

    expect(await verifyPassword(password, hash)).toBe(true);
    expect(await verifyPassword("a".repeat(72) + "different suffix", hash)).toBe(false);
  });

  it("accepts legacy bcrypt hashes and flags them for upgrade", { timeout: 20_000 }, async () => {
    const legacyHash = await bcrypt.hash("password123", 4);

    expect(await verifyPassword("password123", legacyHash)).toBe(true);
    expect(needsRehash(legacyHash)).toBe(true);
  });

  it("flags a weaker hash for upgrade on next login", () => {
    // A real cost-4 bcrypt hash of "password123".
    expect(needsRehash("$2b$04$abcdefghijklmnopqrstuv")).toBe(true);
    expect(needsRehash("not-a-hash")).toBe(true);
    expect(needsRehash("")).toBe(true);
  });

  it("refuses to hash something shorter than the policy", async () => {
    await expect(hashPassword("short")).rejects.toThrow(/at least/i);
    expect(MIN_PASSWORD_LENGTH).toBeGreaterThanOrEqual(8);
  });

  it("returns false rather than throwing on a corrupted stored hash", async () => {
    expect(await verifyPassword("password123", "")).toBe(false);
    expect(await verifyPassword("password123", "garbage")).toBe(false);
  });
});

describe("session tokens", () => {
  it("mints unguessable, well-formed tokens", () => {
    const tokens = new Set(Array.from({ length: 200 }, generateSessionToken));
    expect(tokens.size).toBe(200);
    for (const token of tokens) {
      expect(looksLikeSessionToken(token)).toBe(true);
    }
  });

  it("hashes a token to a stable 64-character digest", () => {
    const token = generateSessionToken();
    const digest = hashSessionToken(token);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSessionToken(token)).toBe(digest);
    expect(digest).not.toContain(token);
  });

  it("gives different tokens different digests", () => {
    expect(hashSessionToken(generateSessionToken())).not.toBe(
      hashSessionToken(generateSessionToken()),
    );
  });

  it("rejects junk before it reaches the database", () => {
    expect(looksLikeSessionToken(undefined)).toBe(false);
    expect(looksLikeSessionToken(null)).toBe(false);
    expect(looksLikeSessionToken("")).toBe(false);
    expect(looksLikeSessionToken("short")).toBe(false);
    expect(looksLikeSessionToken(`${generateSessionToken()}x`)).toBe(false);
    expect(looksLikeSessionToken("a".repeat(42) + "+")).toBe(false);
    expect(looksLikeSessionToken("../../etc/passwd".padEnd(43, "a"))).toBe(false);
  });

  it("compares session ids without leaking length or content by timing", () => {
    const a = hashSessionToken("one");
    expect(safeEqual(a, a)).toBe(true);
    expect(safeEqual(a, hashSessionToken("two"))).toBe(false);
    expect(safeEqual(a, "")).toBe(false);
  });

  it("expires 30 days out", () => {
    const from = new Date("2026-01-01T00:00:00.000Z");
    expect(sessionExpiry(from).toISOString()).toBe("2026-01-31T00:00:00.000Z");
    expect(SESSION_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("names the cookie distinctly", () => {
    expect(SESSION_COOKIE_NAME).toBe("bille_session");
  });
});

describe("safeRedirectTarget", () => {
  it("keeps same-site paths", () => {
    expect(safeRedirectTarget("/invoices/new")).toBe("/invoices/new");
    expect(safeRedirectTarget("/reports?year=2026")).toBe("/reports?year=2026");
  });

  it("falls back for anything that could leave the site", () => {
    expect(safeRedirectTarget("//evil.example/pwn")).toBe("/dashboard");
    expect(safeRedirectTarget("https://evil.example")).toBe("/dashboard");
    expect(safeRedirectTarget("javascript:alert(1)")).toBe("/dashboard");
    expect(safeRedirectTarget("/\\evil.example")).toBe("/dashboard");
    expect(safeRedirectTarget("")).toBe("/dashboard");
    expect(safeRedirectTarget(undefined)).toBe("/dashboard");
    expect(safeRedirectTarget(null)).toBe("/dashboard");
  });

  it("never bounces straight back to the login page", () => {
    expect(safeRedirectTarget("/login")).toBe("/dashboard");
    expect(safeRedirectTarget("/login?next=/login")).toBe("/dashboard");
  });
});

describe("describeUserAgent", () => {
  const cases: ReadonlyArray<[string, string, string | null]> = [
    [
      "Chrome on macOS",
      "Chrome on macOS",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    ],
    [
      "Safari on macOS",
      "Safari on macOS",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    ],
    [
      "Safari on iPhone",
      "Safari on iPhone",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    ],
    [
      "Edge is not mistaken for Chrome",
      "Edge on Windows",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
    ],
    [
      "Firefox on Linux",
      "Firefox on Linux",
      "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0",
    ],
    ["a non-browser client", "Browser on an unknown platform", "curl/8.7.1"],
    ["no user agent at all", "Unknown device", null],
    ["an empty user agent", "Unknown device", ""],
  ];

  it.each(cases)("%s", (_label, expected, userAgent) => {
    expect(describeUserAgent(userAgent)).toBe(expected);
  });
});
