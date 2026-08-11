/**
 * The themes a signed-out visitor can pick from.
 *
 * A guest has no `themes` rows — those are created per business, by
 * `createOwnerAction` — so the landing page cannot offer the picker the editor
 * offers. It offers these instead: plain {@link ThemeRowLike} objects, the
 * exact shape `resolveRenderTheme` already takes, so the guest sheet goes
 * through the same resolver as every other document in the app rather than a
 * second styling path.
 *
 * The field names deliberately match the `themes` table's columns, so
 * `claimGuestDraftAction` can insert the chosen preset as a real theme row for
 * the new business by spreading the same object.
 *
 * Pure — no database, no `server-only` — because the builder needs the swatches
 * on the client and the preview route needs the values on the server.
 */

import type { ThemeRowLike } from "@/lib/render/theme";

export interface GuestThemePreset {
  /** Stable key stored in the draft. Never a uuid — there is no business yet. */
  key: string;
  label: string;
  /** The two swatches the picker shows. */
  swatch: readonly [string, string];
  /** Everything `resolveRenderTheme` and a `themes` insert both need. */
  row: ThemeRowLike;
}

/**
 * Four presets, not forty. Each one only states what it changes; every other
 * field falls through to `DEFAULT_RENDER_THEME`, which is also what a brand-new
 * business's own "Finvoyce Default" row resolves to.
 */
export const GUEST_THEME_PRESETS: readonly GuestThemePreset[] = [
  {
    key: "classic",
    label: "Classic",
    swatch: ["#0066cc", "#f5f5f7"],
    row: {
      name: "Classic",
      layoutTemplateKey: "classic",
      primaryColor: "#0066cc",
      secondaryColor: "#f5f5f7",
      tableHeaderBackgroundColor: "#f5f5f7",
      totalsHighlightColor: "#f5f5f7",
    },
  },
  {
    key: "ink",
    label: "Ink",
    swatch: ["#1d1d1f", "#f2f2f2"],
    row: {
      name: "Ink",
      layoutTemplateKey: "classic",
      primaryColor: "#1d1d1f",
      secondaryColor: "#f2f2f2",
      tableHeaderBackgroundColor: "#1d1d1f",
      tableHeaderTextColor: "#ffffff",
      totalsHighlightColor: "#f2f2f2",
      borderColor: "#d6d6d6",
    },
  },
  {
    key: "sage",
    label: "Sage",
    swatch: ["#2f6b4f", "#eef4f0"],
    row: {
      name: "Sage",
      layoutTemplateKey: "classic",
      primaryColor: "#2f6b4f",
      secondaryColor: "#eef4f0",
      tableHeaderBackgroundColor: "#eef4f0",
      totalsHighlightColor: "#eef4f0",
      borderColor: "#d5e3da",
    },
  },
  {
    key: "clay",
    label: "Clay",
    swatch: ["#a8442a", "#faf1ed"],
    row: {
      name: "Clay",
      layoutTemplateKey: "classic",
      primaryColor: "#a8442a",
      secondaryColor: "#faf1ed",
      tableHeaderBackgroundColor: "#faf1ed",
      totalsHighlightColor: "#faf1ed",
      borderColor: "#eddcd4",
    },
  },
];

export const DEFAULT_GUEST_THEME_KEY = GUEST_THEME_PRESETS[0]!.key;

/**
 * The preset for a key from an untrusted draft, falling back to the first
 * rather than throwing — an unknown key is a stale draft, not an attack, and a
 * preview that refuses to render is worse than one that renders in Classic.
 */
export function guestThemePreset(key: string | null | undefined): GuestThemePreset {
  return GUEST_THEME_PRESETS.find((preset) => preset.key === key) ?? GUEST_THEME_PRESETS[0]!;
}
