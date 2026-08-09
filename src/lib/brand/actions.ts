"use server";

/**
 * Brand asset mutations (§5.1.1, §5.1.4).
 *
 * Every action opens with `requirePermission("manage_branding")` before it
 * touches data — the same permission the theme editor guards itself with
 * (`src/lib/settings/actions.ts`), so a team member without branding rights
 * gets the same answer whichever half of the branding screen they try.
 *
 * File-then-row ordering mirrors `src/lib/expenses/actions.ts`: the upload is
 * validated and written to disk *before* any row is touched, because a
 * filesystem write cannot join the database transaction. If the database step
 * then fails, the orphaned file is removed. Replacing a logo writes the new
 * file first and only deletes the old one after the row commits, so a crash
 * mid-replace leaves the previous logo intact rather than losing both.
 *
 * "Multiple named brand profiles" (§5.1.1) is just multiple `brand_assets`
 * rows — the table already carries a `name` per asset, so no new schema or
 * grouping concept is needed for a multi-brand business.
 */

import { refresh } from "next/cache";
import { and, eq } from "drizzle-orm";

import { db } from "@/db/client";
import { brandAssets, settings, type LogoPlacement } from "@/db/schema";
import {
  assertOwnedByCurrentBusiness,
  isAuthorizationError,
  requirePermission,
  type AuthUser,
} from "@/lib/auth";
import { record as recordAudit } from "@/lib/audit/log";

import { PLACEMENTS } from "./precedence";
import { deleteBrandFile, writeBrandFile } from "./storage";
import { BrandUploadError, validateBrandUpload } from "./validate";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPlacement(value: unknown): value is LogoPlacement {
  return typeof value === "string" && (PLACEMENTS as readonly string[]).includes(value);
}

/** `requirePermission`, translated into a message instead of a thrown error. */
async function guard(): Promise<AuthUser> {
  return requirePermission("manage_branding");
}

/* -------------------------------------------------------------------------- */
/* Upload                                                                     */
/* -------------------------------------------------------------------------- */

export interface BrandAssetFormState {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Partial<Record<"name" | "file" | "placement", string>>;
}

export const emptyBrandAssetState: BrandAssetFormState = { status: "idle" };

/**
 * Upload a new named brand profile. The first asset an account ever uploads
 * becomes the account default automatically, so a fresh install has a logo on
 * its documents the moment one is added — the seed does the same thing for a
 * database that starts with no assets at all.
 */
export async function uploadBrandAssetAction(
  _previous: BrandAssetFormState,
  formData: FormData,
): Promise<BrandAssetFormState> {
  let user: AuthUser;
  try {
    user = await guard();
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const name = String(formData.get("name") ?? "").trim();
  const placementRaw = formData.get("placement");
  const file = formData.get("file");

  const fieldErrors: BrandAssetFormState["fieldErrors"] = {};
  if (name === "") fieldErrors.name = "Give this logo a name.";
  if (!isPlacement(placementRaw)) fieldErrors.placement = "Choose a placement.";
  if (!(file instanceof File) || file.size === 0) fieldErrors.file = "Choose a PNG, JPG or SVG file.";

  if (Object.keys(fieldErrors).length > 0) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors };
  }

  let validated;
  try {
    validated = await validateBrandUpload(file as File);
  } catch (error) {
    if (error instanceof BrandUploadError) {
      return {
        status: "error",
        message: error.message,
        fieldErrors: { file: error.message },
      };
    }
    throw error;
  }

  const storagePath = await writeBrandFile(validated.bytes, validated.extension, user.businessId);

  try {
    const created = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: brandAssets.id })
        .from(brandAssets)
        .where(eq(brandAssets.businessId, user.businessId))
        .limit(1);
      const isFirst = !existing;

      const [row] = await tx
        .insert(brandAssets)
        .values({
          businessId: user.businessId,
          name,
          storagePath,
          originalFilename: (file as File).name || `logo.${validated.extension}`,
          mimeType: validated.mimeType,
          byteSize: validated.byteSize,
          width: validated.width,
          height: validated.height,
          placement: placementRaw as LogoPlacement,
          checksum: validated.checksum,
          isDefault: isFirst,
          uploadedByUserId: user.id,
        })
        .returning({ id: brandAssets.id });
      if (!row) throw new Error("The logo could not be saved.");

      if (isFirst) {
        await tx
          .insert(settings)
          .values({ businessId: user.businessId, defaultBrandAssetId: row.id })
          .onConflictDoUpdate({
            target: settings.businessId,
            set: { defaultBrandAssetId: row.id, updatedAt: new Date() },
          });
      }

      return row;
    });

    await recordAudit({
      entityType: "brand_assets",
      entityId: created.id,
      action: "created",
      summary: `Logo "${name}" uploaded${validated.removed.length > 0 ? " (SVG sanitised on upload)" : ""}.`,
    });
  } catch (error) {
    await deleteBrandFile(storagePath);
    throw error;
  }

  refresh();
  return {
    status: "success",
    message:
      validated.removed.length > 0
        ? `"${name}" uploaded. Some SVG content was removed for safety.`
        : `"${name}" uploaded.`,
  };
}

/* -------------------------------------------------------------------------- */
/* Replace, placement, default, remove — row actions                         */
/* -------------------------------------------------------------------------- */

/** Replace the file behind an existing brand profile; its name and placement stay. */
export async function replaceBrandAssetAction(id: string, file: File): Promise<void> {
  await guard();
  if (!UUID_PATTERN.test(id)) throw new Error("That logo could not be found.");

  const [existing] = await db.select().from(brandAssets).where(eq(brandAssets.id, id)).limit(1);
  if (!existing) throw new Error("That logo could not be found.");
  await assertOwnedByCurrentBusiness(existing.businessId);

  let validated;
  try {
    validated = await validateBrandUpload(file);
  } catch (error) {
    if (error instanceof BrandUploadError) throw new Error(error.message);
    throw error;
  }

  const storagePath = await writeBrandFile(validated.bytes, validated.extension, existing.businessId);

  try {
    await db
      .update(brandAssets)
      .set({
        storagePath,
        originalFilename: file.name || `logo.${validated.extension}`,
        mimeType: validated.mimeType,
        byteSize: validated.byteSize,
        width: validated.width,
        height: validated.height,
        checksum: validated.checksum,
        updatedAt: new Date(),
      })
      .where(and(eq(brandAssets.id, id), eq(brandAssets.businessId, existing.businessId)));
  } catch (error) {
    await deleteBrandFile(storagePath);
    throw error;
  }

  await deleteBrandFile(existing.storagePath);

  await recordAudit({
    entityType: "brand_assets",
    entityId: id,
    action: "updated",
    summary: `Logo "${existing.name}" replaced.`,
  });

  refresh();
}

/** Where the logo sits in the document header (§5.1.1). */
export async function setBrandAssetPlacementAction(
  id: string,
  placement: LogoPlacement,
): Promise<void> {
  await guard();
  if (!UUID_PATTERN.test(id)) throw new Error("That logo could not be found.");
  if (!isPlacement(placement)) throw new Error("That is not a valid placement.");

  const [existing] = await db
    .select({ businessId: brandAssets.businessId })
    .from(brandAssets)
    .where(eq(brandAssets.id, id))
    .limit(1);
  if (!existing) throw new Error("That logo could not be found.");
  await assertOwnedByCurrentBusiness(existing.businessId);

  await db
    .update(brandAssets)
    .set({ placement, updatedAt: new Date() })
    .where(and(eq(brandAssets.id, id), eq(brandAssets.businessId, existing.businessId)));

  await recordAudit({
    entityType: "brand_assets",
    entityId: id,
    action: "updated",
    summary: `Placement set to ${placement.replace("_", " ")}.`,
  });

  refresh();
}

/**
 * Make one asset the account default. Mirrors
 * `setDefaultThemeAction` in `src/lib/settings/actions.ts`: the unique index
 * `brand_assets_single_default` allows exactly one `is_default` row, so the
 * demotion and promotion run in one transaction, and the `settings` pointer is
 * kept in step since `resolveBranding` prefers it over the flag.
 *
 * NOTE: `brand_assets_single_default` (see `src/db/schema.ts`) is a *global*
 * partial unique index on `is_default` alone, not `(business_id, is_default)`.
 * The demotion below is correctly scoped to this business, but the index
 * itself is not — so a second business setting its own default logo will hit
 * a unique-constraint violation once any business anywhere already has one.
 * That is a schema fix outside this file's ownership; flagging it rather than
 * editing `src/db/schema.ts`/migrations here.
 */
export async function setDefaultBrandAssetAction(id: string): Promise<void> {
  await guard();
  if (!UUID_PATTERN.test(id)) throw new Error("That logo could not be found.");

  const [existing] = await db
    .select({ businessId: brandAssets.businessId })
    .from(brandAssets)
    .where(eq(brandAssets.id, id))
    .limit(1);
  if (!existing) throw new Error("That logo could not be found.");
  await assertOwnedByCurrentBusiness(existing.businessId);

  const businessId = existing.businessId;

  await db.transaction(async (tx) => {
    // Demotion is scoped to this business only — every other tenant's
    // `is_default` row must stay untouched.
    await tx
      .update(brandAssets)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(eq(brandAssets.businessId, businessId));

    await tx
      .update(brandAssets)
      .set({ isDefault: true, updatedAt: new Date() })
      .where(and(eq(brandAssets.id, id), eq(brandAssets.businessId, businessId)));

    await tx
      .insert(settings)
      .values({ businessId, defaultBrandAssetId: id })
      .onConflictDoUpdate({
        target: settings.businessId,
        set: { defaultBrandAssetId: id, updatedAt: new Date() },
      });
  });

  await recordAudit({
    entityType: "brand_assets",
    entityId: id,
    action: "updated",
    summary: "Set as the account default logo.",
  });

  refresh();
}

/** Remove a brand profile. Documents and themes pointing at it fall back one rung. */
export async function removeBrandAssetAction(id: string): Promise<void> {
  await guard();
  if (!UUID_PATTERN.test(id)) throw new Error("That logo could not be found.");

  const [existing] = await db.select().from(brandAssets).where(eq(brandAssets.id, id)).limit(1);
  if (!existing) return;
  await assertOwnedByCurrentBusiness(existing.businessId);

  await db
    .delete(brandAssets)
    .where(and(eq(brandAssets.id, id), eq(brandAssets.businessId, existing.businessId)));
  await deleteBrandFile(existing.storagePath);

  await recordAudit({
    entityType: "brand_assets",
    entityId: id,
    action: "deleted",
    summary: `Logo "${existing.name}" removed.`,
  });

  refresh();
}
