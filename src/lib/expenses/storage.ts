import "server-only";

/**
 * Receipt files on disk.
 *
 * Uploads live *outside* `public/`, under an upload root that defaults to
 * `<project>/uploads` and can be moved with `UPLOADS_DIR`. Nothing in that
 * directory is reachable by URL: the only way back to a receipt is
 * `/expenses/receipts/<attachment id>`, which checks the session first and
 * resolves the path from the database row (see `./receipts.ts`
 * `resolveStoredPath`). The filesystem path is never rendered, logged into a
 * page, or accepted from a request.
 *
 * The root is created on first write together with a `.gitignore` containing
 * `*`, so an operator's `git status` stays clean and a receipt can never be
 * committed by accident — the directory ignores itself rather than depending on
 * a rule in the repository's root `.gitignore`.
 */

import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { resolveStoredPath } from "./receipt-paths";
import {
  MAX_RECEIPT_BYTES,
  ReceiptStorageError,
  formatBytes,
  receiptStoragePath,
  sanitizeFilename,
  validateReceiptUpload,
  type ReceiptMimeType,
} from "./receipts";

/** Absolute path of the upload root. */
export function uploadRoot(): string {
  const configured = process.env.UPLOADS_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), "uploads");
}

const GITIGNORE_BODY = `# Uploaded files — never committed.\n*\n`;

/** Creates the upload root (once) and makes it self-ignoring for git. */
async function ensureUploadRoot(): Promise<string> {
  const root = uploadRoot();
  await mkdir(root, { recursive: true, mode: 0o700 });
  await writeFile(path.join(root, ".gitignore"), GITIGNORE_BODY, { flag: "w" });
  return root;
}

export interface StoredReceipt {
  /** The uuid the attachment row must be created with. */
  attachmentId: string;
  /** Path relative to the upload root — this is what goes in the database. */
  storagePath: string;
  originalFilename: string;
  mimeType: ReceiptMimeType;
  byteSize: number;
  /** SHA-256 of the bytes, so a duplicate upload is detectable. */
  checksum: string;
}

export type SaveReceiptResult =
  | { ok: true; receipt: StoredReceipt }
  | { ok: false; message: string };

/**
 * Validates and writes an uploaded receipt.
 *
 * The size is checked from `File.size` *before* the bytes are pulled into
 * memory, so an oversized upload is rejected without buffering it.
 */
export async function saveReceiptFile(input: {
  file: File;
  expenseDate: string;
}): Promise<SaveReceiptResult> {
  const { file, expenseDate } = input;

  if (file.size > MAX_RECEIPT_BYTES) {
    return {
      ok: false,
      message: `Receipts must be ${formatBytes(MAX_RECEIPT_BYTES)} or smaller — that file is ${formatBytes(file.size)}.`,
    };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validateReceiptUpload({ byteSize: bytes.byteLength, bytes });
  if (!validation.ok) return validation;

  const attachmentId = randomUUID();
  const storagePath = receiptStoragePath({
    attachmentId,
    expenseDate,
    extension: validation.extension,
  });

  const root = await ensureUploadRoot();
  const destination = resolveStoredPath(root, storagePath);
  await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  await writeFile(destination, bytes, { mode: 0o600, flag: "wx" });

  return {
    ok: true,
    receipt: {
      attachmentId,
      storagePath,
      originalFilename: sanitizeFilename(file.name),
      mimeType: validation.mimeType,
      byteSize: bytes.byteLength,
      checksum: createHash("sha256").update(bytes).digest("hex"),
    },
  };
}

/** Reads a stored receipt back. Throws `ReceiptStorageError` when it is gone. */
export async function readReceiptFile(storagePath: string): Promise<Uint8Array> {
  const destination = resolveStoredPath(uploadRoot(), storagePath);
  try {
    const contents = await readFile(destination);
    return new Uint8Array(contents);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "EISDIR") {
      throw new ReceiptStorageError("The receipt file is no longer on disk.");
    }
    throw error;
  }
}

/**
 * Removes a receipt from disk. Best effort by design: the database row is the
 * record, and a failed unlink must not roll back a delete the user asked for.
 * Anything left behind is an orphan file, not an orphan reference.
 */
export async function deleteReceiptFile(storagePath: string): Promise<void> {
  try {
    await rm(resolveStoredPath(uploadRoot(), storagePath), { force: true });
  } catch (error) {
    console.error("Failed to remove receipt file", { storagePath, error });
  }
}

export async function deleteReceiptFiles(storagePaths: readonly string[]): Promise<void> {
  await Promise.all(storagePaths.map((storagePath) => deleteReceiptFile(storagePath)));
}
