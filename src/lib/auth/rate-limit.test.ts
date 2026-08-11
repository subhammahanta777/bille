import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// requesterIp() reads a request header and the trusted-hop count; both are
// mocked so the header-parsing rule can be exercised without a live request.
// vi.hoisted, because vi.mock factories are hoisted above normal declarations.
const { headerBag, envBag } = vi.hoisted(() => ({
  headerBag: { "x-forwarded-for": "", "x-real-ip": "" } as Record<string, string>,
  envBag: { TRUSTED_PROXY_HOPS: 1 },
}));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => headerBag[name] || null }),
}));
vi.mock("@/env", () => ({ env: envBag }));

import { clearAttempts, consumeAttempt, requesterIp } from "./rate-limit";

function setRequest(opts: { xff?: string; realIp?: string; hops?: number }): void {
  headerBag["x-forwarded-for"] = opts.xff ?? "";
  headerBag["x-real-ip"] = opts.realIp ?? "";
  envBag.TRUSTED_PROXY_HOPS = opts.hops ?? 1;
}

describe("requesterIp — X-Forwarded-For trust boundary", () => {
  it("with one trusted hop, reads the proxy-appended right end, ignoring a client-forged prefix", async () => {
    // Attacker sends `X-Forwarded-For: 9.9.9.9`; the edge proxy appends the
    // real peer. The forged value must not become the throttle key.
    setRequest({ xff: "9.9.9.9, 203.0.113.7", hops: 1 });
    expect(await requesterIp()).toBe("203.0.113.7");
  });

  it("a rotating forged prefix cannot change the key", async () => {
    setRequest({ xff: "1.1.1.1, 203.0.113.7", hops: 1 });
    const first = await requesterIp();
    setRequest({ xff: "2.2.2.2, 203.0.113.7", hops: 1 });
    const second = await requesterIp();
    expect(first).toBe("203.0.113.7");
    expect(second).toBe("203.0.113.7");
  });

  it("honours a deeper trusted chain (hops=2)", async () => {
    setRequest({ xff: "9.9.9.9, 203.0.113.7, 10.0.0.1", hops: 2 });
    expect(await requesterIp()).toBe("203.0.113.7");
  });

  it("with hops=0 the header is untrusted and ignored", async () => {
    setRequest({ xff: "9.9.9.9", realIp: "203.0.113.7", hops: 0 });
    expect(await requesterIp()).toBe("203.0.113.7");
  });

  it("falls back to a shared bucket when nothing resolves", async () => {
    setRequest({ xff: "", realIp: "", hops: 1 });
    expect(await requesterIp()).toBe("unknown");
  });
});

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

// `consumeSignupAttempt` and `consumeLoginAttempt` are Postgres-backed (they
// have to survive the container sleeping — see `./rate-limit.ts`), so their
// coverage lives in `src/test/integration/durable-rate-limit.spec.ts` where a
// real database exists. Stubbing the upsert here would only test the stub: the
// whole correctness argument is that the `on conflict do update` is atomic,
// which is a property of Postgres, not of this module.
