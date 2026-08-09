/**
 * The branding precedence rules of §5.1.3, as pure functions.
 *
 * > Logo and theme settings should apply consistently across all document types
 * > that share the branded layout … while allowing per-document-type overrides
 * > where the business needs them.
 *
 * In practice that is a three-rung ladder, and it is written down exactly once —
 * here:
 *
 *   1. the theme chosen on the **document** itself,
 *   2. otherwise the default theme for that **document type**,
 *   3. otherwise the **account** default.
 *
 * The logo follows the same shape one level down: the asset pinned to the
 * document, otherwise the asset attached to the resolved theme, otherwise the
 * account default asset.
 *
 * This module is deliberately **pure** — no database, no `server-only`, no
 * session. That is what makes the ladder testable (`./precedence.test.ts`
 * walks every rung) and what lets the renderer apply it to rows it has already
 * fetched for a batch of documents. `./resolve.ts` is the thin database-backed
 * wrapper that loads the rows and calls these.
 */

import type { LogoPlacement } from "@/db/schema";
import type { DocumentType } from "@/lib/documents/types";

/** Which rung of the ladder produced the answer. Shown in the UI as provenance. */
export type ThemeSource = "document" | "document_type" | "account" | "none";
export type BrandAssetSource = "document" | "theme" | "account" | "none";

/** The minimum a theme row must expose to take part in resolution. */
export interface ThemeCandidate {
  id: string;
  scope: "account" | "document_type";
  documentType: DocumentType | null;
  isDefault: boolean;
}

export interface BrandAssetCandidate {
  id: string;
  isDefault: boolean;
}

export interface ThemeSelectionInput {
  /** `documents.theme_id` — the per-document override. */
  documentThemeId?: string | null;
  documentType?: DocumentType | null;
  /** `settings.default_theme_id` — the account pointer, if one is set. */
  accountDefaultThemeId?: string | null;
}

export interface ThemeSelection<T extends ThemeCandidate> {
  theme: T | null;
  source: ThemeSource;
}

/**
 * Apply the theme ladder to rows already in memory.
 *
 * The account rung has two spellings: the explicit `settings.default_theme_id`
 * pointer wins, and the `scope = 'account' and is_default` flag is the fallback
 * for an install that never set the pointer. A `document_type`-scoped theme only
 * applies to its own type, and only when it is that type's default — a
 * non-default theme scoped to invoices is a saved configuration, not a rule.
 *
 * A `documentThemeId` that names a theme which no longer exists falls through
 * rather than resolving to nothing: the document keeps rendering, one rung down.
 */
export function selectTheme<T extends ThemeCandidate>(
  available: readonly T[],
  input: ThemeSelectionInput,
): ThemeSelection<T> {
  const { documentThemeId, documentType, accountDefaultThemeId } = input;

  if (documentThemeId) {
    const chosen = available.find((theme) => theme.id === documentThemeId);
    if (chosen) return { theme: chosen, source: "document" };
  }

  if (documentType) {
    const forType = available.find(
      (theme) =>
        theme.scope === "document_type" &&
        theme.documentType === documentType &&
        theme.isDefault,
    );
    if (forType) return { theme: forType, source: "document_type" };
  }

  if (accountDefaultThemeId) {
    const pointed = available.find((theme) => theme.id === accountDefaultThemeId);
    if (pointed) return { theme: pointed, source: "account" };
  }

  const accountDefault = available.find(
    (theme) => theme.scope === "account" && theme.isDefault,
  );
  if (accountDefault) return { theme: accountDefault, source: "account" };

  return { theme: null, source: "none" };
}

export interface BrandAssetSelectionInput {
  /** `documents.brand_asset_id` — a logo pinned to this one document. */
  documentBrandAssetId?: string | null;
  /** `themes.brand_asset_id` — the logo belonging to the resolved theme. */
  themeBrandAssetId?: string | null;
  /** `settings.default_brand_asset_id`. */
  accountDefaultBrandAssetId?: string | null;
}

export interface BrandAssetSelection<A extends BrandAssetCandidate> {
  asset: A | null;
  source: BrandAssetSource;
}

/**
 * The logo ladder: document → theme → account.
 *
 * As with themes, the account rung prefers the settings pointer and falls back
 * to the `is_default` flag on `brand_assets`, which is what the seed sets and
 * what "Make default" on the branding screen maintains.
 */
export function selectBrandAsset<A extends BrandAssetCandidate>(
  available: readonly A[],
  input: BrandAssetSelectionInput,
): BrandAssetSelection<A> {
  const { documentBrandAssetId, themeBrandAssetId, accountDefaultBrandAssetId } = input;

  if (documentBrandAssetId) {
    const pinned = available.find((asset) => asset.id === documentBrandAssetId);
    if (pinned) return { asset: pinned, source: "document" };
  }

  if (themeBrandAssetId) {
    const viaTheme = available.find((asset) => asset.id === themeBrandAssetId);
    if (viaTheme) return { asset: viaTheme, source: "theme" };
  }

  if (accountDefaultBrandAssetId) {
    const pointed = available.find((asset) => asset.id === accountDefaultBrandAssetId);
    if (pointed) return { asset: pointed, source: "account" };
  }

  const flagged = available.find((asset) => asset.isDefault);
  if (flagged) return { asset: flagged, source: "account" };

  return { asset: null, source: "none" };
}

/**
 * Where the logo sits in the header. A theme may override the asset's own
 * placement — the same logo can be centred on a delivery note and left-aligned
 * on an invoice without uploading it twice.
 */
export function resolvePlacement(
  themePlacement: LogoPlacement | null | undefined,
  assetPlacement: LogoPlacement | null | undefined,
): LogoPlacement {
  return themePlacement ?? assetPlacement ?? "header_left";
}

/** Human labels for the three placements (§5.1.1). */
export const PLACEMENT_LABELS: Record<LogoPlacement, string> = {
  header_left: "Header left",
  header_center: "Header centre",
  header_right: "Header right",
};

export const PLACEMENTS: readonly LogoPlacement[] = [
  "header_left",
  "header_center",
  "header_right",
];

/** How a resolved theme or logo was arrived at, phrased for the branding screen. */
export const THEME_SOURCE_LABELS: Record<ThemeSource, string> = {
  document: "Chosen on the document",
  document_type: "Default for this document type",
  account: "Account default",
  none: "No theme configured",
};

export const ASSET_SOURCE_LABELS: Record<BrandAssetSource, string> = {
  document: "Pinned to the document",
  theme: "From the theme",
  account: "Account default",
  none: "No logo",
};

/**
 * The application-relative URL a logo is served from.
 *
 * It is a row id, never a path: `/api/brand/[assetId]` authenticates the
 * request and looks the storage key up itself, so nothing about the
 * filesystem layout ever leaves the server. Pure and dependency-free (unlike
 * the rest of `./resolve.ts`) so client components can build the URL without
 * pulling in a `server-only` module.
 */
export function brandAssetUrl(assetId: string): string {
  return `/api/brand/${assetId}`;
}
