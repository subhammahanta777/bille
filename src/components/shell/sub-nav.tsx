"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";

import { isRouteActive, PRIMARY_CTA, PRIMARY_NAV } from "./nav-routes";

/**
 * {component.sub-nav-frosted}
 *
 * 52px strip on {colors.canvas-parchment} at 80% with a backdrop blur, sticking
 * below the global nav. Left: the product name in {typography.tagline} (21px /
 * 600). Right: inline links in {typography.button-utility} (14px) ending in the
 * persistent {component.button-primary} CTA.
 *
 * Responsive, per the design doc's collapsing strategy: at 833px and below the
 * inline links move into a tray and the strip keeps only the product name and
 * the primary CTA. Between 833px and roughly 1000px ten labels are wider than
 * the strip, so the link row scrolls horizontally rather than wrapping — the
 * bar's 52px height is a fixed part of the system and must not grow.
 */
export function SubNav() {
  const pathname = usePathname();
  const [trayOpen, setTrayOpen] = React.useState(false);

  // The tray is closed by the links inside it (see onClick below) rather than by
  // an effect watching the pathname — those links are the only way to navigate
  // from it, and an effect here would be a cascading render.
  const closeTray = React.useCallback(() => setTrayOpen(false), []);

  return (
    <div
      className="sticky top-0 z-40 border-b border-hairline bg-canvas-parchment/80 backdrop-blur-xl backdrop-saturate-[1.8]"
      onKeyDown={(event) => {
        if (event.key === "Escape" && trayOpen) closeTray();
      }}
    >
      <nav
        aria-label="Primary"
        className="mx-auto flex h-[52px] max-w-[1440px] items-center gap-md px-lg"
      >
        <Link
          href="/dashboard"
          className="shrink-0 font-display text-tagline text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-focus"
        >
          finvoyce
        </Link>

        <ul className="hidden min-w-0 flex-1 items-center justify-end gap-md overflow-x-auto lg:flex xl:gap-lg">
          {PRIMARY_NAV.map((route) => {
            const active = isRouteActive(pathname, route.href);
            return (
              <li key={route.href} className="shrink-0">
                <Link
                  href={route.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "whitespace-nowrap border-b py-[2px] text-button-utility transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-focus",
                    active
                      ? "border-ink text-ink"
                      : "border-transparent text-ink-muted-80 hover:text-ink",
                  )}
                >
                  {route.label}
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="ml-auto flex shrink-0 items-center gap-sm lg:ml-0">
          <ButtonLink href={PRIMARY_CTA.href} size="compact">
            {PRIMARY_CTA.label}
          </ButtonLink>

          <Button
            variant="iconCircular"
            size="compact"
            aria-label={trayOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={trayOpen}
            aria-controls="sub-nav-tray"
            onClick={() => setTrayOpen((open) => !open)}
            // {component.button-icon-circular} is scoped to imagery in the design
            // doc (carousels, in-image controls), so its translucent chip surface
            // doesn't belong on this chrome control — only its 44/36px hit target,
            // radius-vs-shape independence and press/focus behaviour are reused.
            className="rounded-sm bg-transparent lg:hidden"
          >
            <span className="sr-only">Navigation</span>
            <span aria-hidden="true" className="flex w-[18px] flex-col gap-[4px]">
              <span className="h-px w-full bg-ink" />
              <span className="h-px w-full bg-ink" />
              <span className="h-px w-full bg-ink" />
            </span>
          </Button>
        </div>
      </nav>

      {trayOpen ? (
        <div
          id="sub-nav-tray"
          className="border-t border-hairline bg-canvas-parchment lg:hidden"
        >
          <ul className="mx-auto max-w-[1440px] px-lg py-sm">
            {PRIMARY_NAV.map((route) => {
              const active = isRouteActive(pathname, route.href);
              return (
                <li key={route.href} className="border-b border-hairline last:border-b-0">
                  <Link
                    href={route.href}
                    aria-current={active ? "page" : undefined}
                    onClick={closeTray}
                    className={cn(
                      "flex flex-col py-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
                      active ? "text-ink" : "text-ink-muted-80",
                    )}
                  >
                    {/*
                      No `text-body` here: `--color-body` and `--text-body` are
                      both defined in globals.css, so Tailwind resolves the
                      `text-body` utility as a *colour*, which would override the
                      muted tone inherited from the link. 17px is inherited from
                      <body> anyway. See README.md.
                    */}
                    <span>{route.label}</span>
                    {route.description ? (
                      <span className="text-caption text-ink-muted-48">{route.description}</span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
