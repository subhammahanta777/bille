import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// vi.hoisted, because vi.mock factories are hoisted above normal declarations.
const { CLIENT_ID } = vi.hoisted(() => ({
  CLIENT_ID: "1234567890-abc.apps.googleusercontent.com",
}));

// `google.ts` reaches the database only from `signInWithGoogle`, which is not
// under test here — the claim assertions and the `next` validation are pure.
// Stubbing the db-touching imports keeps this file free of a live Postgres,
// which is the point of testing those rules as pure functions at all.
vi.mock("@/env", () => ({
  env: {
    NODE_ENV: "test",
    APP_URL: "https://finvoyce.com",
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: "secret",
  },
  googleSsoConfigured: () => true,
}));
vi.mock("@/db/client", () => ({ db: {} }));
vi.mock("@/lib/accounts/create-owner", () => ({ createOwnerRecord: async () => ({}) }));
vi.mock("@/lib/accounts/store", () => ({
  isUniqueViolation: () => false,
  markEmailVerified: async () => {},
  prepareAccountTokenStore: async () => {},
}));

import {
  googleIdentityFromIdToken,
  parseHandshake,
  startGoogleOAuth,
} from "./google";

const NOW = Date.UTC(2026, 7, 10);

/**
 * An id_token as Google's token endpoint hands it over — the signature is a
 * placeholder because `googleIdentityFromIdToken` deliberately does not check
 * one (see its comment); everything it *does* check lives in the payload.
 */
function idToken(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
  return `${encode({ alg: "RS256", kid: "abc" })}.${encode(payload)}.c2lnbmF0dXJl`;
}

function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    iss: "https://accounts.google.com",
    aud: CLIENT_ID,
    exp: Math.floor(NOW / 1000) + 3600,
    email: "Owner@Example.com",
    email_verified: true,
    name: "Ada Lovelace",
    ...overrides,
  };
}

describe("googleIdentityFromIdToken", () => {
  it("accepts a well-formed token and lowercases the email", () => {
    expect(googleIdentityFromIdToken(idToken(validPayload()), CLIENT_ID, NOW)).toEqual({
      email: "owner@example.com",
      name: "Ada Lovelace",
    });
  });

  it("accepts the bare `accounts.google.com` issuer spelling", () => {
    const token = idToken(validPayload({ iss: "accounts.google.com" }));
    expect(googleIdentityFromIdToken(token, CLIENT_ID, NOW)?.email).toBe("owner@example.com");
  });

  it("rejects a token minted for a different OAuth client", () => {
    // The assertion that stops an id_token from an attacker's own Google client
    // being replayed here as whoever it names.
    const token = idToken(validPayload({ aud: "999-evil.apps.googleusercontent.com" }));
    expect(googleIdentityFromIdToken(token, CLIENT_ID, NOW)).toBeNull();
  });

  it("rejects an issuer that is not Google", () => {
    const token = idToken(validPayload({ iss: "https://accounts.google.com.evil.test" }));
    expect(googleIdentityFromIdToken(token, CLIENT_ID, NOW)).toBeNull();
  });

  it("rejects an expired token", () => {
    const token = idToken(validPayload({ exp: Math.floor(NOW / 1000) - 1 }));
    expect(googleIdentityFromIdToken(token, CLIENT_ID, NOW)).toBeNull();
  });

  it("rejects an unverified address, including a stringified `\"true\"`", () => {
    expect(
      googleIdentityFromIdToken(idToken(validPayload({ email_verified: false })), CLIENT_ID, NOW),
    ).toBeNull();
    expect(
      googleIdentityFromIdToken(idToken(validPayload({ email_verified: "true" })), CLIENT_ID, NOW),
    ).toBeNull();
  });

  it("rejects a missing email, a missing exp, and a malformed token", () => {
    for (const payload of [
      validPayload({ email: undefined }),
      validPayload({ exp: undefined }),
      validPayload({ exp: "9999999999" }),
    ]) {
      expect(googleIdentityFromIdToken(idToken(payload), CLIENT_ID, NOW)).toBeNull();
    }
    expect(googleIdentityFromIdToken("not.a.jwt", CLIENT_ID, NOW)).toBeNull();
    expect(googleIdentityFromIdToken("onlyonesegment", CLIENT_ID, NOW)).toBeNull();
  });

  it("falls back to the local part when Google sends no name", () => {
    const token = idToken(validPayload({ name: "   " }));
    expect(googleIdentityFromIdToken(token, CLIENT_ID, NOW)?.name).toBe("owner");
  });
});

describe("startGoogleOAuth — the `next` path is validated before it is stored", () => {
  it("keeps a same-site path", () => {
    expect(startGoogleOAuth("/invoices/new").handshake.next).toBe("/invoices/new");
  });

  it("falls back to /dashboard for anything that could redirect off-site", () => {
    for (const hostile of [
      "https://evil.example/steal",
      "//evil.example",
      "http:/\\evil.example",
      "dashboard",
      "javascript:alert(1)",
      "",
      null,
      undefined,
    ]) {
      expect(startGoogleOAuth(hostile).handshake.next).toBe("/dashboard");
    }
  });

  it("sends a PKCE challenge that is the S256 hash of the stored verifier", () => {
    const { handshake, authorizeUrl } = startGoogleOAuth("/dashboard");
    const params = new URL(authorizeUrl).searchParams;
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("code_challenge")).toBe(
      createHash("sha256").update(handshake.verifier).digest("base64url"),
    );
    expect(params.get("scope")).toBe("openid email profile");
    expect(params.get("client_id")).toBe(CLIENT_ID);
    expect(params.get("redirect_uri")).toBe("https://finvoyce.com/api/auth/google/callback");
  });
});

describe("parseHandshake", () => {
  it("round-trips what startGoogleOAuth produced", () => {
    const { handshake } = startGoogleOAuth("/clients");
    expect(parseHandshake(JSON.stringify(handshake))).toEqual(handshake);
  });

  it("re-validates the destination on the way out", () => {
    const tampered = JSON.stringify({ state: "s", verifier: "v", next: "//evil.example" });
    expect(parseHandshake(tampered)?.next).toBe("/dashboard");
  });

  it("returns null for a missing, malformed, or incomplete cookie", () => {
    for (const value of [undefined, null, "", "{", "[]", '{"state":"s"}', '{"state":"","verifier":"v"}']) {
      expect(parseHandshake(value)).toBeNull();
    }
  });
});
