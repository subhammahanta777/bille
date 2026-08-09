# Bille UI primitives

Every primitive here encodes a component key from `DESIGN-apple.md` (referenced
below as `{component.x}`). The design tokens themselves live in
`src/app/globals.css` as Tailwind 4 `@theme` values, named one-for-one with the
YAML front matter of the design doc.

**Import from the barrel:** `import { Button, Card, Table } from "@/components/ui"`.

## Non-negotiables these components exist to enforce

- **One accent.** `{colors.primary}` (Action Blue `#0066cc`) is the only
  interactive colour in the product. Nothing else is ever blue; nothing
  interactive is ever another colour.
- **No raw hex.** Use token utilities (`bg-primary`, `text-ink`,
  `border-hairline`). If you find yourself typing `#`, stop.
- **No shadows.** The system has exactly one, `shadow-product`, reserved for
  imagery resting on a surface. Elevation is a surface change or a hairline.
- **Radius grammar never mixes.** `rounded-pill` = actions, `rounded-sm` (8px) =
  compact utility, `rounded-lg` (18px) = cards, `rounded-md` (11px) = pearl
  capsules only.
- **Body copy is 17px** (`text-body`), not 16px. Weight 500 does not exist in
  this system; the ladder is 300 / 400 / 600 / 700.
- **Press state** is `active:scale-95` on every button; **focus** is a 2px
  `primary-focus` outline. Both are already in `buttonClasses`.
- **Money is never hand-formatted.** Render it with `<MoneyText>`.

## Components

| Component | Design-doc key | Notes |
|---|---|---|
| `Button` | `{component.button-primary}`, `-secondary-pill`, `-dark-utility`, `-pearl-capsule`, `-store-hero`, `-icon-circular` | `variant` selects the grammar; `size="compact"` tightens metrics for dense surfaces. `asChild` renders the styling onto a child element. |
| `ButtonLink` | same | A `next/link` wearing button styling — use this for navigation-shaped actions. |
| `buttonClasses()` | same | The raw class contract, for the rare non-component case (e.g. a `<label>` file picker). |
| `TextLink` / `TextButton` | `{component.text-link}`, `{component.text-link-on-dark}` | `tone="dark"` switches to Sky Link Blue for dark surfaces. Never use `tone="dark"` on light. |
| `Card`, `CardHeader`, `CardBody`, `CardFooter` | `{component.store-utility-card}` | `bg-canvas` + `border-hairline` + `rounded-lg` + `{spacing.lg}` padding. No shadow. |
| `Input`, `SearchInput` | `{component.search-input}` | `variant="search"` is the 44px pill; `variant="field"` (default) is the `rounded-sm` working-form control. |
| `Textarea`, `Select`, `Checkbox` | — (system extension) | Same control surface as `Input`, same label/hint/error slots. |
| `Field`, `controlClasses()` | — (system extension) | The shared label / hint / error scaffolding, if you need to wrap a bespoke control. |
| `Table`, `THead`, `TBody`, `TFoot`, `TRow`, `TH`, `TCell` | — (dense-data dialect) | Hairline separators, `text-caption` headers in `ink-muted-80`, 17px body cells, `numeric` for right-aligned `tabular-nums`. |
| `StatusPill`, `Badge` | — (system extension) | Draft / Sent / Paid / Unpaid / Overdue. See the decision note below. |
| `EmptyState` | — | Parchment panel inside a hairline `rounded-lg` frame. |
| `PageHeader` | — | `display-md` title, optional `lead` subtitle, right-aligned action slot. |
| `SectionDivider` | — | Hairline rule, optionally with a caption label. |
| `MoneyText` | — | Renders a `Money` through `format()` with `tabular-nums`. |
| `Slot`, `cn()` | — | Internals: `asChild` support and class joining. |

## Two documented extensions

The design doc's "Known Gaps" section says validation states were never
surfaced, and the system has no status palette. Both gaps are filled here in a
way that stays inside the system rather than importing convention from
elsewhere.

**Form errors (`field.tsx`).** There is no semantic red token and adding one
would break the single-accent rule. Error is an *ink-weight escalation*: the
control's border goes from `hairline` to `ink`, the message renders in
`caption-strong` ink with a leading `!`, and `aria-invalid` is set. This is not
colour-only, which is also the accessible choice.

**Document status (`status-pill.tsx`).** Status is carried by three signals
instead of hue: an ink-tone ladder (`ink-muted-48` → `ink-muted-80` → `ink`), a
surface step (canvas → pearl → parchment), and, for the one state that needs
action now (overdue), a full **ink inversion** — the doc's "alternate surface
before adding chrome" rule applied at pill scale. A leading dot, hollow or
filled, separates outstanding from settled so meaning never rests on tone alone.
The ink inversion is the system's single semantic tint: use it for overdue and
nothing else, or it stops meaning anything.

## Application shell

`src/components/shell/` holds the chrome, wired up in `src/app/(app)/layout.tsx`:

- `GlobalNav` — `{component.global-nav}`: 44px, `bg-surface-black`,
  `text-nav-link`.
- `SubNav` — `{component.sub-nav-frosted}`: 52px sticky strip, parchment at 80%
  with backdrop blur, "Bille" in `text-tagline`, all primary links, persistent
  primary CTA. Collapses to a tray at 833px and below.
- `AppFooter` — `{component.footer}`: parchment, dense link columns, fine-print
  legal row.
- `nav-routes.ts` — the single source of truth for navigation. **Feature agents
  must not edit the nav**; every planned route is already listed there.

The shell's `<main>` already provides the content container (1440px lock,
`{spacing.lg}` gutters, `{spacing.xl}` vertical rhythm). Pages should start with
`<PageHeader>` and render straight into it — do not add another outer padding
wrapper.

## Caveat: `text-body` is a colour utility, not a size utility

`globals.css` defines both `--color-body` (#1d1d1f) and `--text-body` (17px), and
Tailwind resolves `text-*` against the colour namespace first. **`text-body`
therefore compiles to `color: var(--color-body)`, not to `font-size: 17px`.**

This is benign in practice and every primitive here is written around it:

- `<body>` already sets the full `{typography.body}` metrics (17px / 1.47 /
  -0.374px) and Tailwind's preflight gives form controls and buttons
  `font: inherit`, so anything without an explicit size utility already renders
  the body token.
- The generated colour utilities are sorted alphabetically, so `text-ink`,
  `text-ink-muted-*`, `text-on-dark`, `text-on-primary`, `text-primary*` all come
  *after* `text-body` and win when both are present. Pair `text-body` with an
  explicit colour and you get the colour you asked for.
- What you must not do is put `text-body` on an element that is meant to inherit
  a colour from its parent — it will silently repaint it ink.

Every other rung of the ladder (`text-body-strong`, `text-caption`,
`text-tagline`, `text-display-md`, `text-nav-link`, …) is unambiguous and emits
size, line-height, letter-spacing and weight as intended.

## Caveat on `className` overrides

`cn()` is a plain joiner: there is no `tailwind-merge`, so a `className` that
conflicts with a class the component already emits is resolved by stylesheet
order, not by argument order. Each primitive emits any given CSS property once
and exposes props (`variant`, `size`, `padding`, `numeric`, `tone`) for the
choices that matter — use those rather than fighting the class list.
