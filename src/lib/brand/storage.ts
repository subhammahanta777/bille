import "server-only";

/**
 * Where uploaded brand assets live on disk.
 *
 * Two invariants hold this module together, and every other file in
 * `src/lib/brand` depends on both:
 *
 *  1. **The database stores a relative path, never an absolute one.** The
 *     `brand_assets.storage_path` column holds `brand/<uuid>.png` — a key
 *     inside the upload root, not a filesystem location. Moving the root, or
 *     swapping local disk for object storage later, is then a change to this
 *     file alone, and a leaked row exposes nothing about the host.
 *  2. **A stored path is resolved through `absolutePathFor`, which refuses to
 *     escape the root.** Nothing outside `uploads/` can be read through a brand
 *     asset even if a row is tampered with, because `..`, an absolute path and a
 *     symlink-shaped key are all rejected before `readFile` is reached.
 *
 * Filenames are freshly generated UUIDs. The name the user uploaded is kept in
 * `original_filename` for display and re-download only; it never touches the
 * filesystem, so `../../.env` and `logo.svg\0.png` are not filenames this
 * application can be persuaded to write.
 *
 * The root is `<repo>/uploads` by default (gitignored, see `uploads/.gitignore`)
 * and can be pointed elsewhere with `BILLE_UPLOAD_DIR` for a deployment that
 * mounts a volume.
 */

import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Absolute path of the upload root. Created lazily on first write. */
export const UPLOAD_ROOT = path.resolve(
  process.env.BILLE_UPLOAD_DIR?.trim() || path.join(process.cwd(), "uploads"),
);

/** Sub-directory, and therefore the prefix of every brand `storage_path`. */
export const BRAND_DIRECTORY = "brand";

export class StoragePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoragePathError";
  }
}

/**
 * Turn a stored key into an absolute path, or throw.
 *
 * Rejects absolute keys, parent traversal, NUL bytes and anything that resolves
 * outside the root. Exported because it is worth testing in isolation — the
 * whole security of "serve a file by row id" rests on it.
 */
export function absolutePathFor(storagePath: string): string {
  if (storagePath === "" || storagePath.includes("\0")) {
    throw new StoragePathError("Invalid storage path.");
  }
  if (path.isAbsolute(storagePath) || /^[a-zA-Z]:[\\/]/.test(storagePath)) {
    throw new StoragePathError("Invalid storage path.");
  }

  const normalised = path.normalize(storagePath);
  if (normalised.split(/[\\/]/).some((segment) => segment === "..")) {
    throw new StoragePathError("Invalid storage path.");
  }

  const absolute = path.resolve(UPLOAD_ROOT, normalised);
  if (absolute !== UPLOAD_ROOT && !absolute.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new StoragePathError("Invalid storage path.");
  }

  return absolute;
}

/** SHA-256 of the stored bytes, so a duplicate upload is detectable. */
export function checksumOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Write bytes under a newly generated key and return it.
 *
 * The caller has already validated and (for SVG) rewritten the bytes; this
 * function does not inspect them.
 */
export async function writeBrandFile(
  bytes: Uint8Array,
  extension: string,
): Promise<string> {
  const safeExtension = extension.replace(/[^a-z0-9]/gi, "").toLowerCase();
  if (safeExtension === "") throw new StoragePathError("Invalid file extension.");

  const storagePath = `${BRAND_DIRECTORY}/${randomUUID()}.${safeExtension}`;
  const absolute = absolutePathFor(storagePath);

  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, bytes, { mode: 0o640, flag: "wx" });

  return storagePath;
}

/** Read a stored asset. Returns null when the row outlives its file. */
export async function readBrandFile(storagePath: string): Promise<Buffer | null> {
  try {
    return await readFile(absolutePathFor(storagePath));
  } catch (error) {
    if (error instanceof StoragePathError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Delete a stored asset. Never throws for a file that is already gone: removing
 * a logo must succeed even when the bytes vanished with a bad restore.
 */
export async function deleteBrandFile(storagePath: string): Promise<void> {
  try {
    await rm(absolutePathFor(storagePath), { force: true });
  } catch (error) {
    console.error("Brand asset file could not be deleted", { storagePath, error });
  }
}
