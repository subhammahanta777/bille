import Link from "next/link";

import { FOOTER_COLUMNS } from "./nav-routes";

/**
 * {component.footer}
 *
 * {colors.canvas-parchment} ground, 64px vertical padding, dense link columns in
 * {typography.dense-link} (17px / 2.41 line-height — the relaxed leading is what
 * makes the columns scannable), column headings in {typography.caption-strong},
 * and a legal row in {typography.fine-print} / {colors.ink-muted-48}.
 *
 * Note on link colour: footer links use {colors.ink-muted-80}, not Action Blue.
 * {component.footer} specifies ink-muted-80 as the region's text colour and the
 * reference footer is deliberately monochrome — a wall of blue would read as
 * accent noise. Action Blue remains the only accent, it is simply not spent
 * here.
 */
export function AppFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto border-t border-hairline bg-canvas-parchment">
      <div className="mx-auto max-w-[1440px] px-lg py-[64px]">
        <div className="grid grid-cols-1 gap-lg sm:grid-cols-2 lg:grid-cols-4">
          {FOOTER_COLUMNS.map((column) => (
            <div key={column.heading}>
              <h2 className="font-text text-caption-strong text-ink">{column.heading}</h2>
              <ul className="mt-xs">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-dense-link text-ink-muted-80 hover:underline hover:underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-xl border-t border-hairline pt-lg">
          <p className="text-fine-print text-ink-muted-48">
            finvoyce is invoicing and business management. Copyright {year}. Everything you put in
            can be exported at any time. All amounts are shown in the currency recorded on each
            document.
          </p>
        </div>
      </div>
    </footer>
  );
}
