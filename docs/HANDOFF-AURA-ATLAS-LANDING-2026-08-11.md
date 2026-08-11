# Aura Atlas landing page handover

**Date:** 11 August 2026  
**Audience:** Claude / the next implementation agent  
**Status:** Design and current copy approved by the user; changes are local and uncommitted.

## Outcome

Aura Atlas is now the default signed-out Finvoyce landing page. It keeps the application light and Apple-like while adding an Action Blue GPU fluid plane, an interactive COBE receivables globe, a magnetic CTA, an interactive paper invoice, and the real guest invoice builder.

The user explicitly approved the design and the current copy. Preserve both unless they request a new direction.

## Preview routes

- Production-style signed-out preview: `http://localhost:3000/?demo=1`
- Aura Atlas with the concept switcher: `http://localhost:3000/?demo=1&design=event-horizon`
- Other retained studies:
  - `http://localhost:3000/?demo=1&design=paper-trail`
  - `http://localhost:3000/?demo=1&design=soft-power`
  - `http://localhost:3000/?demo=1&design=signal-room`

`/` renders Aura Atlas for signed-out visitors. A confirmed session still redirects to `/dashboard`. The `?demo=1` parameter intentionally bypasses that redirect for review.

## Approved copy

Hero:

- Kicker: `INVOICING FOR SMALL BUSINESS · FREE TO START`
- Headline: `Send invoices. / See what is paid.`
- Body: `Create a polished invoice in minutes. Then track every paid, unpaid and overdue balance while keeping control of your data.`
- CTA: `Create a free invoice`

Transition section:

- Kicker: `EVERY DOCUMENT · EVERY PAYMENT · ONE CLEAR VIEW`
- Headline: `Less time on admin. / More time for the work.`

Builder section:

- Kicker: `NO ACCOUNT NEEDED TO START`
- Headline: `Your next invoice is minutes away.`
- Body: `Add your business and client details, choose a look, and preview the finished PDF as you type. Download when it is ready; save it to Finvoyce when you want to.`
- Steps: `Your business` → `Invoice details` → `Preview & download`

Metadata now positions Finvoyce as: `Create invoices, track payments, own your data`.

## Files and responsibilities

### Landing composition

- `src/app/page.tsx`
  - Preserves the session redirect and `?demo=1` escape hatch.
  - Makes Aura Atlas (`event-horizon`) the default.
  - Shows the concept switcher only when a valid `?design=` value is present.
  - Contains the approved page title and description.

- `src/components/landing/landing-options.tsx`
  - Contains all four concepts and their copy.
  - `AuraAtlas` is the selected production design.
  - Production Aura Atlas receives the normal navigation/footer; query-string studies receive the concept switcher.
  - `BuildSection` embeds the real `InvoiceBuilder` with `compactPreview`.

- `src/components/landing/landing-options.module.css`
  - Owns the complete visual system and responsive behavior.
  - Uses the approved Finvoyce palette: `#0066cc`, `#0071e3`, `#2997ff`, `#1d1d1f`, `#f5f5f7`, `#fafafc`, and white.

### Effects

- `src/components/landing/fluid-wind.tsx`
  - Dynamically imports `webgl-fluid-enhanced`.
  - Uses only Finvoyce Action Blue shades.
  - Starts near the viewport and pauses outside it.
  - Does not start for `prefers-reduced-motion: reduce`.
  - **Important approved behavior:** there are no initial splats and no repeating timer. Blue fluid appears only when the visitor moves over the plane. Do not restore `multipleSplats(...)`, an interval, or any other automatic “blue balloon” emission.

- `src/components/landing/interactive-world.tsx`
  - Dynamically imports COBE and caps device pixel ratio at `1.5`.
  - Supports auto-rotation, pointer dragging, arrow-key rotation, Action Blue markers and arcs.
  - Hovering or focusing a market row moves the globe to that market.
  - Intersection observation pauses rendering outside the viewport.
  - Reduced motion disables auto-rotation and animated market transitions while retaining direct interaction.

- `src/components/landing/hero-effects.tsx`
  - `MagneticCta` applies restrained pointer attraction and resets on leave/blur.
  - `PaperLighting` applies pointer-positioned light and small perspective tilt to the mock invoice.
  - Both become static under reduced motion.

### Guest invoice section

- `src/components/landing/invoice-builder.tsx`
  - Adds the optional `compactPreview` prop used only by the landing concepts.

- `src/components/landing/guest-preview.tsx`
  - Adds the optional compact preview treatment.
  - Caps the preview at `min(680px, 72dvh)` and allows internal scrolling, preventing an invoice from leaving a large blank tail on the landing page.

### Dependencies and test

- `package.json` and `pnpm-lock.yaml`
  - Add `cobe@2.0.1`.
  - Add `webgl-fluid-enhanced@0.8.0`.

- `src/components/landing/interactive-world.test.ts`
  - Covers shortest-angle globe targeting.

## Layering contract

The stacking order is intentional and easy to regress:

1. The Aura fluid container fills the entire hero with `inset: 0`, `width: 100%`, `height: 100%`, no circular radius, and `z-index: 5`.
2. The hero copy does not create a higher stacking context, so fluid is visible over the headline and body.
3. The magnetic CTA is `z-index: 6`, the globe is `z-index: 6`, and the paper invoice is `z-index: 7`; all remain clickable/interactive above the fluid canvas.
4. The hero itself clips the simulation only at the hero boundary. Do not put the fluid back inside a circular or fixed-size container.

This arrangement also lets pointer movement over the typography reach the fluid canvas. If the fluid is given `pointer-events: none`, the interaction will stop.

## Responsive and accessibility contract

- Desktop: paper at upper right, globe at lower right, fluid across the whole hero.
- Mobile: the hero grows to make room for the paper and globe; neither should overlap the CTA.
- The globe canvas is focusable and labelled, and arrow keys rotate it.
- Market rows are real buttons and work with hover or keyboard focus.
- Focus rings use Finvoyce Action Blue.
- Reduced motion must keep the page usable and static rather than merely slowing effects.

## Current validation

Completed successfully on 11 August 2026:

- `pnpm typecheck`
- ESLint on the changed landing files
- `pnpm exec vitest run src/components/landing/interactive-world.test.ts`
- Local HTTP checks returned `200` for the default page and retained concept routes.

The full Vitest run previously completed **709 of 710 tests**. The only failure was an unrelated Puppeteer PDF test because Chrome could not launch inside the sandbox.

### Build environment caveat

The normal Turbopack production build passed after the initial landing implementation. A later build attempt after CSS/copy-only refinements was blocked by this Codex sandbox: Turbopack's PostCSS evaluation could not bind a temporary local port (`EPERM`). The Webpack fallback is not representative because the existing Edge instrumentation dependency graph imports Puppeteer and Nodemailer Node modules. Re-run `pnpm build` in a normal local or CI environment before release.

## Worktree safety

The landing changes are not committed. Several landing files are new and therefore untracked. Do not reset or clean the worktree.

These pre-existing user-owned items are unrelated to the landing page and must be preserved:

- Modified: `docs/HANDOFF-2026-08-10.md`
- Untracked: `test-results/`

## Recommended next actions

1. Review `http://localhost:3000/?demo=1` at desktop and mobile widths in a normal browser.
2. Confirm WebGL performance on a lower-powered phone and Safari.
3. Run `pnpm build` outside the restricted Codex sandbox.
4. Commit the landing files separately from unrelated worktree changes.

Before changing Next.js code, read the repository `AGENTS.md` and the relevant guide in `node_modules/next/dist/docs/`; this project uses Next.js 16 conventions that may differ from older assumptions.
