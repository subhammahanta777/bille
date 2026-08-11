import Image from "next/image";
import Link from "next/link";

import { getCurrentUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";

import { AccountMenu } from "./account-menu";

/**
 * {component.global-nav}
 *
 * Slim account-level strip: {colors.surface-black}, 44px tall,
 * {typography.nav-link} (12px) in {colors.on-dark}. This is the only place pure
 * black appears in the product. It carries the home mark and who is signed in,
 * and nothing else: the utility links it used to hold ("All documents",
 * "Reports", "Settings") are all in `PRIMARY_NAV` below it and again in
 * `FOOTER_COLUMNS`, so repeating them here rendered the same destination three
 * times on one page.
 */
export async function GlobalNav() {
  // The strip is the account-level chrome, so it is the place that says who is
  // signed in and offers the way out.
  const user = await getCurrentUser();

  return (
    <div className="bg-surface-black text-on-dark">
      <nav
        aria-label="Account"
        className="mx-auto flex h-11 max-w-[1440px] items-center justify-between px-lg"
      >
        <Link
          href="/dashboard"
          className="flex items-center gap-xs text-nav-link text-on-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-focus"
        >
          <span
            aria-hidden="true"
            className="flex size-[18px] items-center justify-center rounded-xs bg-on-dark p-0.5"
          >
            <Image
              src="/cat-mark-32.png"
              alt=""
              width={32}
              height={32}
              className="size-full object-contain"
            />
          </span>
          <span className="sr-only">finvoyce home</span>
        </Link>

        {user ? <AccountMenu name={user.name} role={ROLE_LABELS[user.role]} /> : null}
      </nav>
    </div>
  );
}
