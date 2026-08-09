import "server-only";

/**
 * Branding resolution — which theme and which logo a given document renders
 * with (§5.1.3).
 *
 * The rules themselves live in `./precedence.ts` as pure functions; this module
 * only loads the rows and applies them. Keeping the split means the renderer can
 * resolve a batch of documents against one snapshot of the tables, and the
 * ladder can be unit-tested without a database.
 *
 * These functions carry **no permission guard**. They are read-only branding
 * configuration and they run in two places that have no session at all: the PDF
 * renderer invoked from a BullMQ worker, and the recurring-invoice generator.
 * The surfaces that expose a document already gate access to that document; the
 * colours it prints in are not separately privileged. Everything that *changes*
 * branding is in `./actions.ts`, behind `manage_branding`.
 */

import { and, eq, inArray } from "drizzle-orm";

import { db } from "@/db/client";
import {
  brandAssets,
  documents,
  settings,
  SETTINGS_ROW_ID,
  themes,
  type BrandAsset,
  type LogoPlacement,
  type Theme,
} from "@/db/schema";
import type { DocumentType } from "@/lib/documents/types";

import {
  brandAssetUrl,
  resolvePlacement,
  selectBrandAsset,
  selectTheme,
  type BrandAssetSource,
  type ThemeSource,
} from "./precedence";
import { readBrandFile } from "./storage";

export {
  brandAssetUrl,
  resolvePlacement,
  selectBrandAsset,
  selectTheme,
  type BrandAssetSource,
  type ThemeSource,
} from "./precedence";

/* -------------------------------------------------------------------------- */
/* Account-level pointers                                                     */
/* -------------------------------------------------------------------------- */

interface AccountDefaults {
  defaultThemeId: string | null;
  defaultBrandAssetId: string | null;
}

/** The account rung of both ladders. Absent on an install with no settings row. */
async function accountDefaults(): Promise<AccountDefaults> {
  const [row] = await db
    .select({
      defaultThemeId: settings.defaultThemeId,
      defaultBrandAssetId: settings.defaultBrandAssetId,
    })
    .from(settings)
    .where(eq(settings.id, SETTINGS_ROW_ID))
    .limit(1);

  return {
    defaultThemeId: row?.defaultThemeId ?? null,
    defaultBrandAssetId: row?.defaultBrandAssetId ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/* Themes                                                                     */
/* -------------------------------------------------------------------------- */

export interface ResolveThemeInput {
  /** Resolve for a stored document: its theme and type are read from the row. */
  documentId?: string | null;
  /** Or state them directly — the editor's live preview has no row yet. */
  documentType?: DocumentType | null;
  themeId?: string | null;
}

export interface ResolvedTheme {
  theme: Theme | null;
  source: ThemeSource;
}

/**
 * The theme a document renders with, by §5.1.3's precedence.
 *
 * Returns `{ theme: null, source: "none" }` on an install with no themes at
 * all — the renderer falls back to its built-in classic layout rather than
 * failing, so a fresh database still produces a PDF.
 */
export async function resolveTheme(input: ResolveThemeInput = {}): Promise<ResolvedTheme> {
  let documentType = input.documentType ?? null;
  let themeId = input.themeId ?? null;

  if (input.documentId) {
    const [row] = await db
      .select({ themeId: documents.themeId, documentType: documents.documentType })
      .from(documents)
      .where(eq(documents.id, input.documentId))
      .limit(1);
    if (row) {
      themeId = themeId ?? row.themeId;
      documentType = documentType ?? row.documentType;
    }
  }

  const [candidates, defaults] = await Promise.all([
    db.select().from(themes),
    accountDefaults(),
  ]);

  return selectTheme(candidates, {
    documentThemeId: themeId,
    documentType,
    accountDefaultThemeId: defaults.defaultThemeId,
  });
}

/** The default theme for one document type, if the account has set one. */
export async function documentTypeTheme(documentType: DocumentType): Promise<Theme | null> {
  const [row] = await db
    .select()
    .from(themes)
    .where(
      and(
        eq(themes.scope, "document_type"),
        eq(themes.documentType, documentType),
        eq(themes.isDefault, true),
      ),
    )
    .limit(1);
  return row ?? null;
}

/* -------------------------------------------------------------------------- */
/* Logos                                                                      */
/* -------------------------------------------------------------------------- */

export interface ResolveBrandAssetInput {
  documentId?: string | null;
  /** A logo pinned to the document, when the caller already has it. */
  brandAssetId?: string | null;
  /** The resolved theme's asset, when the caller already resolved the theme. */
  themeBrandAssetId?: string | null;
  /** Or a theme id, to read that from. */
  themeId?: string | null;
  documentType?: DocumentType | null;
}

export interface ResolvedBrandAsset {
  asset: BrandAsset | null;
  source: BrandAssetSource;
}

/**
 * The logo a document renders with: document → theme → account.
 *
 * Given only a `documentId` this reads the document's own pin *and* resolves its
 * theme, so a caller that has nothing but an id still gets the full ladder.
 */
export async function resolveBrandAsset(
  input: ResolveBrandAssetInput = {},
): Promise<ResolvedBrandAsset> {
  let documentBrandAssetId = input.brandAssetId ?? null;
  let themeBrandAssetId = input.themeBrandAssetId ?? null;
  let themeId = input.themeId ?? null;
  let documentType = input.documentType ?? null;

  if (input.documentId) {
    const [row] = await db
      .select({
        brandAssetId: documents.brandAssetId,
        themeId: documents.themeId,
        documentType: documents.documentType,
      })
      .from(documents)
      .where(eq(documents.id, input.documentId))
      .limit(1);
    if (row) {
      documentBrandAssetId = documentBrandAssetId ?? row.brandAssetId;
      themeId = themeId ?? row.themeId;
      documentType = documentType ?? row.documentType;
    }
  }

  if (themeBrandAssetId === null) {
    const { theme } = await resolveTheme({ themeId, documentType });
    themeBrandAssetId = theme?.brandAssetId ?? null;
  }

  const [assets, defaults] = await Promise.all([
    db.select().from(brandAssets),
    accountDefaults(),
  ]);

  return selectBrandAsset(assets, {
    documentBrandAssetId,
    themeBrandAssetId,
    accountDefaultBrandAssetId: defaults.defaultBrandAssetId,
  });
}

/* -------------------------------------------------------------------------- */
/* Both at once                                                               */
/* -------------------------------------------------------------------------- */

export interface ResolvedBranding {
  theme: Theme | null;
  themeSource: ThemeSource;
  asset: BrandAsset | null;
  assetSource: BrandAssetSource;
  /** Where the logo goes, with the theme's override applied. */
  placement: LogoPlacement;
  /** False when the resolved theme switches the logo off. */
  showLogo: boolean;
  /** Authenticated URL for the logo, or null. Never a filesystem path. */
  logoUrl: string | null;
}

/**
 * Everything a document surface needs in one round trip: theme, logo, placement.
 *
 * Both ladders are applied to the *same* snapshot of the tables, so a theme and
 * a logo can never disagree about which brand profile is in force. When the
 * resolved theme has `showLogo` off, the asset is resolved but reported as
 * absent — the renderer prints no logo, and the branding screen can still say
 * which one it would have used.
 */
export async function resolveBranding(
  input: ResolveThemeInput & { brandAssetId?: string | null } = {},
): Promise<ResolvedBranding> {
  let documentThemeId = input.themeId ?? null;
  let documentBrandAssetId = input.brandAssetId ?? null;
  let documentType = input.documentType ?? null;

  if (input.documentId) {
    const [row] = await db
      .select({
        themeId: documents.themeId,
        brandAssetId: documents.brandAssetId,
        documentType: documents.documentType,
      })
      .from(documents)
      .where(eq(documents.id, input.documentId))
      .limit(1);
    if (row) {
      documentThemeId = documentThemeId ?? row.themeId;
      documentBrandAssetId = documentBrandAssetId ?? row.brandAssetId;
      documentType = documentType ?? row.documentType;
    }
  }

  const [themeRows, assetRows, defaults] = await Promise.all([
    db.select().from(themes),
    db.select().from(brandAssets),
    accountDefaults(),
  ]);

  const { theme, source: themeSource } = selectTheme(themeRows, {
    documentThemeId,
    documentType,
    accountDefaultThemeId: defaults.defaultThemeId,
  });

  const { asset, source: assetSource } = selectBrandAsset(assetRows, {
    documentBrandAssetId,
    themeBrandAssetId: theme?.brandAssetId ?? null,
    accountDefaultBrandAssetId: defaults.defaultBrandAssetId,
  });

  const showLogo = theme?.showLogo ?? true;

  return {
    theme,
    themeSource,
    asset: showLogo ? asset : null,
    assetSource: showLogo ? assetSource : "none",
    placement: resolvePlacement(theme?.logoPlacement, asset?.placement),
    showLogo,
    logoUrl: showLogo && asset ? brandAssetUrl(asset.id) : null,
  };
}

/* -------------------------------------------------------------------------- */
/* Serving                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * The logo as a `data:` URI, for the PDF renderer.
 *
 * Puppeteer prints from a page that carries no session cookie, so it cannot
 * fetch `/api/brand/…`; inlining the bytes is both simpler and faster than
 * minting a one-shot token. Returns null when the file behind the row is
 * missing, so a lost upload degrades to a document without a logo rather than a
 * failed render.
 */
export async function brandAssetDataUri(asset: BrandAsset): Promise<string | null> {
  const bytes = await readBrandFile(asset.storagePath);
  if (!bytes) return null;
  return `data:${asset.mimeType};base64,${bytes.toString("base64")}`;
}

/**
 * Load several assets by id in one query — for a batch render that would
 * otherwise resolve the same logo once per document.
 */
export async function loadBrandAssets(ids: readonly string[]): Promise<BrandAsset[]> {
  const unique = [...new Set(ids)].filter((id) => id !== "");
  if (unique.length === 0) return [];
  return db.select().from(brandAssets).where(inArray(brandAssets.id, unique));
}
