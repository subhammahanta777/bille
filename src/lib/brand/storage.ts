import "server-only";

/**
 * Where uploaded brand assets live.
 *
 * Two backends, chosen the same way `src/lib/email/config.ts` picks between
 * real SMTP and the local `.mail/` dev mailbox: if R2 credentials
 * (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`)
 * are set, every read/write goes to Cloudflare R2 (S3-compatible); otherwise
 * it falls back to local disk under `uploads/`, so local dev never needs a
 * cloud account. This exists because Render's free tier has no persistent
 * disk — anything written to the container's filesystem is gone on the next
 * deploy or restart, which silently deleted every uploaded logo.
 *
 * Three invariants hold this module together, and every other file in
 * `src/lib/brand` depends on all three, regardless of backend:
 *
 *  1. **The database stores a relative key, never a full location.** The
 *     `brand_assets.storage_path` column holds `brand/<businessId>/<uuid>.png`
 *     — a key, not a filesystem path or URL. A leaked row exposes nothing
 *     about the host or bucket.
 *  2. **A local-disk key is resolved through `absolutePathFor`, which refuses
 *     to escape the upload root** — `..`, an absolute path and a
 *     symlink-shaped key are all rejected before `readFile` is reached. (R2
 *     keys have no filesystem to escape; the object simply doesn't exist
 *     under an unexpected key.)
 *  3. **Every key is namespaced under the uploading business's id.** This is
 *     defence in depth, not the primary access control — the primary control
 *     is that every caller of `readBrandFile`/`deleteBrandFile` must first
 *     load the owning `brand_assets` row scoped to (or checked against) the
 *     current business, the same as any other tenant table. Namespacing the
 *     key means that even a bug that lets one business's row resolve to
 *     another's bytes cannot happen by coincidence of layout, and a raw
 *     `storage_path` value leaked some other way (a log line, a backup
 *     listing) reveals which business it belongs to without the database.
 *
 * Filenames are freshly generated UUIDs. The name the user uploaded is kept in
 * `original_filename` for display and re-download only; it never becomes part
 * of a key, so `../../.env` and `logo.svg\0.png` are not filenames this
 * application can be persuaded to write.
 *
 * The local-disk root is `<repo>/uploads` by default (gitignored, see
 * `uploads/.gitignore`) and can be pointed elsewhere with `BILLE_UPLOAD_DIR`.
 */

import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Absolute path of the upload root. Created lazily on first write.
 *
 * `turbopackIgnore`: a non-literal `path.resolve` argument is a hard
 * production-build error under Turbopack ("could not statically analyze"),
 * not just a warning — but this is a runtime filesystem location (an env var,
 * or cwd + a literal), never bundled data, so there is nothing to trace.
 */
export const UPLOAD_ROOT = path.resolve(
  /* turbopackIgnore: true */ process.env.BILLE_UPLOAD_DIR?.trim() || path.join(process.cwd(), "uploads"),
);

/** Sub-directory, and therefore the prefix of every brand `storage_path`. */
export const BRAND_DIRECTORY = "brand";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/*
 * R2 config is read lazily, on first actual use — never at module import
 * time. `next build` imports every route module (even force-dynamic ones) to
 * collect its page data, so validating required env vars at import time
 * breaks the production build for anyone whose build environment doesn't
 * carry real R2 credentials (see the Dockerfile/render.yaml history: the
 * same mistake with DATABASE_URL/REDIS_URL broke the build the same way).
 */
interface R2Config {
  bucket: string;
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function readR2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET?.trim();
  const configured = [accountId, accessKeyId, secretAccessKey, bucket].filter(Boolean).length;
  if (configured !== 4) {
    if (configured > 0 || process.env.NODE_ENV === "production") {
      throw new Error(
        "R2 storage is not fully configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET.",
      );
    }
    return null;
  }
  return { accountId: accountId!, accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey!, bucket: bucket! };
}

/**
 * A network failure, bad credentials, or a bucket that doesn't exist all
 * surface from the S3 SDK as opaque, differently-shaped errors (a `TypeError`
 * for "fetch failed", an `AccessDenied`/`NoSuchBucket` service exception for
 * the rest). Wrapped once here so every caller — the upload action, the
 * download route, the backup exporter — gets one recognisable, actionable
 * message instead of raw SDK internals, and the original error is kept as
 * `cause` for whoever reads the server log.
 */
function wrapR2Error(operation: "upload" | "download", cause: unknown): Error {
  const detail = cause instanceof Error ? cause.message : String(cause);
  return new Error(`Brand asset storage (R2) failed during ${operation}: ${detail}`, { cause });
}

let cachedClient: { client: S3Client; accountId: string } | null = null;

/** One client per account id, rebuilt only if the config actually changes. */
function r2Client(config: R2Config): S3Client {
  if (cachedClient && cachedClient.accountId === config.accountId) return cachedClient.client;
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
  cachedClient = { client, accountId: config.accountId };
  return client;
}

/**
 * Write bytes under a newly generated key, namespaced to `businessId`, and
 * return the key.
 *
 * The caller has already validated and (for SVG) rewritten the bytes; this
 * function does not inspect them. `businessId` must be the uploading
 * business's own id (the caller's session, never a value taken from the
 * request) — it becomes a key segment, so every asset one business writes
 * lives under its own prefix and can never collide with, or be served from
 * underneath, another business's.
 */
export async function writeBrandFile(
  bytes: Uint8Array,
  extension: string,
  businessId: string,
): Promise<string> {
  if (!UUID_PATTERN.test(businessId)) {
    throw new StoragePathError("Invalid business id.");
  }

  const safeExtension = extension.replace(/[^a-z0-9]/gi, "").toLowerCase();
  if (safeExtension === "") throw new StoragePathError("Invalid file extension.");

  const storagePath = `${BRAND_DIRECTORY}/${businessId}/${randomUUID()}.${safeExtension}`;

  const r2 = readR2Config();
  if (r2) {
    try {
      await r2Client(r2).send(
        new PutObjectCommand({ Bucket: r2.bucket, Key: storagePath, Body: bytes }),
      );
    } catch (error) {
      throw wrapR2Error("upload", error);
    }
    return storagePath;
  }

  const absolute = absolutePathFor(storagePath);
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, bytes, { mode: 0o640, flag: "wx" });
  return storagePath;
}

/** Read a stored asset. Returns null when the row outlives its file. */
export async function readBrandFile(storagePath: string): Promise<Buffer | null> {
  const r2 = readR2Config();
  if (r2) {
    try {
      const response = await r2Client(r2).send(
        new GetObjectCommand({ Bucket: r2.bucket, Key: storagePath }),
      );
      const bytes = await response.Body?.transformToByteArray();
      return bytes ? Buffer.from(bytes) : null;
    } catch (error) {
      if (error instanceof NoSuchKey) return null;
      throw wrapR2Error("download", error);
    }
  }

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
  const r2 = readR2Config();
  if (r2) {
    try {
      await r2Client(r2).send(new DeleteObjectCommand({ Bucket: r2.bucket, Key: storagePath }));
    } catch (error) {
      console.error("Brand asset object could not be deleted", { storagePath, error });
    }
    return;
  }

  try {
    await rm(absolutePathFor(storagePath), { force: true });
  } catch (error) {
    console.error("Brand asset file could not be deleted", { storagePath, error });
  }
}
