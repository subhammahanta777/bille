import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { deliverViaResend } from "./resend";

const mail = { from: "A <a@x.com>", to: ["b@y.com"], subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

afterEach(() => vi.restoreAllMocks());

describe("deliverViaResend", () => {
  it("returns the id on success and posts base64 attachments", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify({ id: "re_1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await deliverViaResend("key", {
      ...mail,
      attachments: [{ filename: "a.txt", content: Buffer.from("hi") }],
    });

    expect(result).toEqual({ ok: true, id: "re_1" });
    const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(body.attachments[0].content).toBe(Buffer.from("hi").toString("base64"));
  });

  it("returns an error on a non-2xx response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 422 })));
    const result = await deliverViaResend("key", mail);
    expect(result.ok).toBe(false);
  });
});
