/**
 * Focused regression coverage for the `/` root path in `src/proxy.ts`.
 *
 * The two behaviours this guards, both added alongside `src/app/page.tsx`
 * (the new public landing page):
 *  - a signed-out request for `/` is *not* redirected to `/login` — it must
 *    fall through to `NextResponse.next()` so the landing page renders;
 *  - a signed-in request for `/` still redirects to `/dashboard`, exactly as
 *    before this change.
 */
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME, generateSessionToken } from "@/lib/auth/tokens";

import { proxy } from "./proxy";

vi.mock("@/lib/auth/store", () => ({
  lookupSessionByToken: vi.fn(),
  touchSession: vi.fn(),
}));

function requestFor(path: string, cookie?: string): NextRequest {
  const headers = new Headers();
  if (cookie) headers.set("cookie", `${SESSION_COOKIE_NAME}=${cookie}`);
  return new NextRequest(new URL(path, "http://localhost:3000"), { headers });
}

describe("proxy at /", () => {
  it("renders the landing page for a signed-out visitor (no redirect)", async () => {
    const response = await proxy(requestFor("/"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.status).toBe(200);
  });

  it("redirects a signed-out visitor with an unresolvable cookie the same way (no redirect)", async () => {
    const { lookupSessionByToken } = await import("@/lib/auth/store");
    vi.mocked(lookupSessionByToken).mockResolvedValueOnce(null);

    const response = await proxy(requestFor("/", generateSessionToken()));

    expect(response.headers.get("location")).toBeNull();
  });

  it("redirects a signed-in visitor at / to /dashboard, exactly as before", async () => {
    const { lookupSessionByToken } = await import("@/lib/auth/store");
    vi.mocked(lookupSessionByToken).mockResolvedValueOnce({
      session: { id: "s1", lastUsedAt: new Date() },
      user: { id: "u1" },
    } as never);

    const response = await proxy(requestFor("/", generateSessionToken()));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/dashboard");
  });

  it("still redirects a signed-out visitor away from a protected route to /login", async () => {
    const response = await proxy(requestFor("/dashboard"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fdashboard",
    );
  });
});
