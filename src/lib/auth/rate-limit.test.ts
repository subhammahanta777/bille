import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  SIGNUP_MAX_ATTEMPTS,
  clearAttempts,
  consumeAttempt,
  consumeSignupAttempt,
} from "./rate-limit";

describe("consumeAttempt", () => {
  it("allows up to the max, then blocks with a positive retry-after", () => {
    const key = `k-${Math.random()}`;
    for (let i = 0; i < 3; i++) {
      expect(consumeAttempt("test-bucket", key, 3, 60_000).allowed).toBe(true);
    }
    const blocked = consumeAttempt("test-bucket", key, 3, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("keeps separate buckets from colliding on the same key", () => {
    const key = `k-${Math.random()}`;
    for (let i = 0; i < 3; i++) consumeAttempt("bucket-a", key, 3, 60_000);
    // Same key, different bucket — a fresh budget, not sharing bucket-a's count.
    expect(consumeAttempt("bucket-b", key, 3, 60_000).allowed).toBe(true);
  });

  it("clearAttempts resets the counter for that bucket+key", () => {
    const key = `k-${Math.random()}`;
    consumeAttempt("test-bucket", key, 1, 60_000);
    expect(consumeAttempt("test-bucket", key, 1, 60_000).allowed).toBe(false);
    clearAttempts("test-bucket", key);
    expect(consumeAttempt("test-bucket", key, 1, 60_000).allowed).toBe(true);
  });
});

describe("consumeSignupAttempt", () => {
  it("throttles repeated signups from the same IP regardless of the email used", () => {
    const ip = `1.2.3.${Math.floor(Math.random() * 255)}`;
    for (let i = 0; i < SIGNUP_MAX_ATTEMPTS; i++) {
      expect(consumeSignupAttempt(ip).allowed).toBe(true);
    }
    expect(consumeSignupAttempt(ip).allowed).toBe(false);
  });
});
