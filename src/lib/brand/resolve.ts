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
 *
 * They are, however, **tenant-scoped**: every query here filters by the
 * business the branding belongs to, exactly like every other tenant table.
 * There are two ways a caller supplies that business:
 *
 *  - **A `documentId`.** The owning `business_id` is read off that document
 *    row itself (never off the session — the two no-session callers above
 *    have none), the same pattern `src/lib/public-links/access.ts` uses. A
 *    caller that also passes an explicit `businessId` gets it validated
 *    against the document's own, so a mismatched pair can never silently
 *    resolve against the wrong tenant's themes or logos.
 *  - **An explicit `businessId`**, for a caller with a session but no
 *    document yet (a live preview before anything is saved) — currently
 *    unused, but every entry point accepts it so a future caller doesn't have
 *    to thread one in some other way.
 *
 * A call with neither resolves to the same empty/`"none"` result an install
 * with no data at all would get, rather than throwing — these functions are a
 * degrade-gracefully rendering fallback, not a gate.
 */

import { and, eq, inArray } from "drizzle-orm";

import { db } from "@/db/client";
import {
  brandAssets,
  documents,
  settings,
  themes,
  type BrandAsset,
  type LogoPlacement,
  type Theme,
} from "@/db/schema";
import { currentBusinessId } from "@/lib/auth/session";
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

/**
 * The account rung of both ladders, for one business. Absent on an install
 * with no settings row yet, and — deliberately — for a `null` businessId
 * (nothing resolved to a tenant), rather than reading across every tenant.
 */
async function accountDefaults(businessId: string | null): Promise<AccountDefaults> {
  if (!businessId) return { defaultThemeId: null, defaultBrandAssetId: null };

  const [row] = await db
    .select({
      defaultThemeId: settings.defaultThemeId,
      defaultBrandAssetId: settings.defaultBrandAssetId,
    })
    .from(settings)
    .where(eq(settings.businessId, businessId))
    .limit(1);

  return {
    defaultThemeId: row?.defaultThemeId ?? null,
    defaultBrandAssetId: row?.defaultBrandAssetId ?? null,
  };
}

/**
 * The effective tenant for a resolution call: an explicit `businessId` wins,
 * otherwise the id read off the document row (if any), otherwise the signed-in
 * caller's own business, otherwise `null` — meaning "nothing to resolve
 * against", not "every business".
 *
 * When both a `businessId` and a `documentBusinessId` are given and they
 * disagree, the document's own tenant wins and the mismatch is logged: that
 * shape only arises from a caller bug (a stale id passed alongside a fresh
 * document), never from user input, so failing safe (scope to the document's
 * real owner, not the caller's claim) is preferable to trusting either blindly.
 */
async function effectiveBusinessId(
  explicit: string | null,
  documentBusinessId: string | null,
): Promise<string | null> {
  if (documentBusinessId) {
    if (explicit && explicit !== documentBusinessId) {
      console.error("Brand resolution businessId mismatch against document owner", {
        explicit,
        documentBusinessId,
      });
    }
    return documentBusinessId;
  }
  if (explicit) return explicit;

  return currentBusinessId();
}

/* -------------------------------------------------------------------------- */
/* Themes                                                                     */
/* -------------------------------------------------------------------------- */

export interface ResolveThemeInput {
  /** Resolve for a stored document: its theme, type and tenant are read from the row. */
  documentId?: string | null;
  /** Or state them directly — the editor's live preview has no row yet. */
  documentType?: DocumentType | null;
  themeId?: string | null;
  /** The tenant to resolve against, when there is no `documentId` to read it from. */
  businessId?: string | null;
}

export interface ResolvedTheme {
  theme: Theme | null;
  source: ThemeSource;
}

/**
 * The theme a document renders with, by §5.1.3's precedence.
 *
 * Returns `{ theme: null, source: "none" }` on an install with no themes at
 * all, or when no tenant could be resolved for the call — the renderer falls
 * back to its built-in classic layout rather than failing, so a fresh
 * database still produces a PDF.
 */
export async function resolveTheme(input: ResolveThemeInput = {}): Promise<ResolvedTheme> {
  let documentType = input.documentType ?? null;
  let themeId = input.themeId ?? null;
  let documentBusinessId: string | null = null;

  if (input.documentId) {
    const [row] = await db
      .select({
        themeId: documents.themeId,
        documentType: documents.documentType,
        businessId: documents.businessId,
      })
      .from(documents)
      .where(eq(documents.id, input.documentId))
      .limit(1);
    if (row) {
      themeId = themeId ?? row.themeId;
      documentType = documentType ?? row.documentType;
      documentBusinessId = row.businessId;
    }
  }

  const businessId = await effectiveBusinessId(input.businessId ?? null, documentBusinessId);
  if (!businessId) return { theme: null, source: "none" };

  const [candidates, defaults] = await Promise.all([
    db.select().from(themes).where(eq(themes.businessId, businessId)),
    accountDefaults(businessId),
  ]);

  return selectTheme(candidates, {
    documentThemeId: themeId,
    documentType,
    accountDefaultThemeId: defaults.defaultThemeId,
  });
}

/** The default theme for one document type, if the account has set one. */
export async function documentTypeTheme(
  documentType: DocumentType,
  businessId: string,
): Promise<Theme | null> {
  const [row] = await db
    .select()
    .from(themes)
    .where(
      and(
        eq(themes.businessId, businessId),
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
  /** The tenant to resolve against, when there is no `documentId` to read it from. */
  businessId?: string | null;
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
  let documentBusinessId: string | null = null;

  if (input.documentId) {
    const [row] = await db
      .select({
        brandAssetId: documents.brandAssetId,
        themeId: documents.themeId,
        documentType: documents.documentType,
        businessId: documents.businessId,
      })
      .from(documents)
      .where(eq(documents.id, input.documentId))
      .limit(1);
    if (row) {
      documentBrandAssetId = documentBrandAssetId ?? row.brandAssetId;
      themeId = themeId ?? row.themeId;
      documentType = documentType ?? row.documentType;
      documentBusinessId = row.businessId;
    }
  }

  const businessId = await effectiveBusinessId(input.businessId ?? null, documentBusinessId);
  if (!businessId) return { asset: null, source: "none" };

  if (themeBrandAssetId === null) {
    const { theme } = await resolveTheme({ themeId, documentType, businessId });
    themeBrandAssetId = theme?.brandAssetId ?? null;
  }

  const [assets, defaults] = await Promise.all([
    db.select().from(brandAssets).where(eq(brandAssets.businessId, businessId)),
    accountDefaults(businessId),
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
  let documentBusinessId: string | null = null;

  if (input.documentId) {
    const [row] = await db
      .select({
        themeId: documents.themeId,
        brandAssetId: documents.brandAssetId,
        documentType: documents.documentType,
        businessId: documents.businessId,
      })
      .from(documents)
      .where(eq(documents.id, input.documentId))
      .limit(1);
    if (row) {
      documentThemeId = documentThemeId ?? row.themeId;
      documentBrandAssetId = documentBrandAssetId ?? row.brandAssetId;
      documentType = documentType ?? row.documentType;
      documentBusinessId = row.businessId;
    }
  }

  const businessId = await effectiveBusinessId(input.businessId ?? null, documentBusinessId);
  if (!businessId) {
    return {
      theme: null,
      themeSource: "none",
      asset: null,
      assetSource: "none",
      placement: resolvePlacement(null, null),
      showLogo: true,
      logoUrl: null,
    };
  }

  const [themeRows, assetRows, defaults] = await Promise.all([
    db.select().from(themes).where(eq(themes.businessId, businessId)),
    db.select().from(brandAssets).where(eq(brandAssets.businessId, businessId)),
    accountDefaults(businessId),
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
 *
 * `businessId` scopes the query so a batch that mixes in a stray id from
 * another tenant (a bug upstream, not user input — nothing here takes ids
 * from a request) silently drops it rather than returning cross-tenant rows.
 */
export async function loadBrandAssets(
  ids: readonly string[],
  businessId: string,
): Promise<BrandAsset[]> {
  const unique = [...new Set(ids)].filter((id) => id !== "");
  if (unique.length === 0) return [];
  return db
    .select()
    .from(brandAssets)
    .where(and(inArray(brandAssets.id, unique), eq(brandAssets.businessId, businessId)));
}
