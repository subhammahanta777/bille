/**
 * `POST /api/cron` authorisation.
 *
 * The route refuses before it imports anything that touches the database, so
 * every refusal case here runs without one. The three job modules are mocked
 * only so the *accepted* case has something to call.
 *
 * The case that matters most is the whitespace one. The first version of this
 * handler trimmed the incoming bearer token but compared it against the raw
 * `process.env.CRON_SECRET`, so a secret pasted into a hosting dashboard with
 * a trailing newline — the normal outcome of copying from a terminal — failed
 * forever, and the deliberately-opaque 404 gave no clue why. It cost a
 * production afternoon. It gets a test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/recurring/scheduler", () => ({
  runDueGeneration: vi.fn(async () => ({ generated: 0, skipped: false, message: "nothing due" })),
}));
vi.mock("@/lib/reminders/evaluate", () => ({
  evaluateAllReminders: vi.fn(async () => ({ businesses: 0, candidates: 0, sent: 0, alreadySent: 0 })),
}));
vi.mock("@/lib/email/queue", () => ({
  drainEmailOutbox: vi.fn(async () => ({ attempted: 0, sent: 0, failed: 0, abandoned: 0 })),
}));

import { POST } from "./route";

const SECRET = "0123456789abcdef0123456789abcdef";

function post(authorization?: string): Request {
  return new Request("https://example.com/api/cron", {
    method: "POST",
    headers: authorization === undefined ? {} : { authorization },
  });
}

const ORIGINAL = process.env.CRON_SECRET;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = ORIGINAL;
  vi.restoreAllMocks();
});

describe("POST /api/cron authorisation", () => {
  it("404s when CRON_SECRET is unset — the route is absent, not open", async () => {
    delete process.env.CRON_SECRET;
    expect((await POST(post(`Bearer ${SECRET}`))).status).toBe(404);
  });

  it("404s when CRON_SECRET is too short to be worth anything", async () => {
    process.env.CRON_SECRET = "tooshort";
    expect((await POST(post("Bearer tooshort"))).status).toBe(404);
  });

  it("404s with no Authorization header", async () => {
    process.env.CRON_SECRET = SECRET;
    expect((await POST(post())).status).toBe(404);
  });

  it("404s on a wrong secret of the same length", async () => {
    process.env.CRON_SECRET = SECRET;
    const wrong = "f".repeat(SECRET.length);
    expect((await POST(post(`Bearer ${wrong}`))).status).toBe(404);
  });

  it("404s on a non-Bearer scheme", async () => {
    process.env.CRON_SECRET = SECRET;
    expect((await POST(post(`Basic ${SECRET}`))).status).toBe(404);
  });

  it("accepts the correct secret", async () => {
    process.env.CRON_SECRET = SECRET;
    const response = await POST(post(`Bearer ${SECRET}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
  });

  it("accepts when the configured secret has stray whitespace (the regression)", async () => {
    // Exactly what a dashboard paste produces.
    process.env.CRON_SECRET = `${SECRET}\n`;
    expect((await POST(post(`Bearer ${SECRET}`))).status).toBe(200);

    process.env.CRON_SECRET = ` ${SECRET} `;
    expect((await POST(post(`Bearer ${SECRET}`))).status).toBe(200);
  });

  it("accepts when the sent token has stray whitespace", async () => {
    process.env.CRON_SECRET = SECRET;
    expect((await POST(post(`Bearer ${SECRET}  `))).status).toBe(200);
  });

  it("never reveals which failure occurred", async () => {
    process.env.CRON_SECRET = SECRET;
    const wrongSecret = await POST(post(`Bearer ${"f".repeat(SECRET.length)}`));
    delete process.env.CRON_SECRET;
    const unconfigured = await POST(post(`Bearer ${SECRET}`));

    // Same status, same body — an unauthenticated caller cannot tell an
    // unconfigured deployment from a wrong guess.
    expect(wrongSecret.status).toBe(unconfigured.status);
    expect(await wrongSecret.text()).toBe(await unconfigured.text());
  });
});
