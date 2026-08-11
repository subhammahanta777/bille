import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LandingOption, isLandingOption } from "@/components/landing/landing-options";
import { googleSsoConfigured } from "@/env";
import { getSession } from "@/lib/auth";
import { todayIso } from "@/lib/documents/types";

export const metadata: Metadata = {
  title: "Finvoyce — Create invoices, track payments, own your data",
  description:
    "Create and download a professional invoice for free. Track paid, unpaid and overdue balances, automate recurring billing, and keep your business data yours.",
};

/**
 * `/`.
 *
 * `src/proxy.ts` already sends a confirmed session straight to `/dashboard`
 * before this ever renders — this page's own `getSession()` check exists only
 * as a backstop for a deployment that bypasses the proxy, the same pattern
 * `/login` uses. In the normal path this component only ever renders for a
 * signed-out visitor.
 *
 * The `?demo=1` escape hatch is honoured here as well as in the proxy, for the
 * same reason and with the same test: a backstop that ignored it would make the
 * proxy's exemption dead code, since one of the two would always bounce.
 */
export default async function LandingPage({ searchParams }: PageProps<"/">) {
  const { demo, design } = await searchParams;

  if (demo !== "1" && (await getSession())) {
    redirect("/dashboard");
  }

  const previewOption = typeof design === "string" && isLandingOption(design) ? design : null;

  return (
    <LandingOption
      option={previewOption ?? "event-horizon"}
      googleEnabled={googleSsoConfigured()}
      todayIso={todayIso()}
      showSwitcher={previewOption !== null}
    />
  );
}
