import { redirect } from "next/navigation";

/**
 * `/` inside the application shell. There is no separate marketing home for a
 * self-hosted tool, so the root belongs to the dashboard.
 *
 * In practice this component never renders: `src/proxy.ts` answers `/` with a
 * real 307 to `/dashboard` (signed in) or to `/login` (signed out) before the
 * request reaches the route group. It stays as a backstop for a deployment that
 * bypasses the proxy — but the proxy is what makes the redirect a *server*
 * redirect. Redirecting from here alone produces a 200 carrying a one-second
 * `<meta http-equiv="refresh">`, because the shell's `loading.tsx` puts this
 * segment behind a Suspense boundary and the response has already started
 * streaming by the time `redirect()` runs.
 *
 * This file is also the only page that resolves to `/` — a `src/app/page.tsx`
 * alongside it would be a duplicate route (route groups add no path segment)
 * and would fail the build.
 */
export default function AppIndexPage() {
  redirect("/dashboard");
}
