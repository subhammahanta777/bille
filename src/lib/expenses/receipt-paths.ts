/**
 * Turning a stored receipt path back into a filesystem path, safely.
 *
 * Split out of `./receipts.ts` because it imports `node:path` and the upload
 * form — a client component — imports the rules in that module. Nothing here is
 * reachable from the browser, and nothing here touches the disk either, so it
 * stays directly unit-testable.
 */

import path from "node:path";

import { ReceiptStorageError } from "./receipts";

const NUL = String.fromCharCode(0);

/**
 * Resolves a stored path against the upload root, refusing anything that would
 * escape it.
 *
 * The stored path is written by this application and should always be benign,
 * but "should always" is not a security control: one bad row — a restored
 * backup, a future importer, a hand-edited record — must not turn the receipt
 * route into an arbitrary file reader. The check is done on the *resolved*
 * path, because that is the only form that cannot be tricked by `..`, by a
 * leading slash, or by a symlink-shaped relative path.
 */
export function resolveStoredPath(root: string, storagePath: string): string {
  if (typeof storagePath !== "string" || storagePath.trim() === "") {
    throw new ReceiptStorageError("The receipt has no stored path.");
  }
  if (storagePath.includes(NUL)) {
    throw new ReceiptStorageError("The stored path is not a valid path.");
  }

  const absoluteRoot = path.resolve(root);
  const resolved = path.resolve(absoluteRoot, storagePath);
  const relative = path.relative(absoluteRoot, resolved);

  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new ReceiptStorageError("The stored path is outside the upload directory.");
  }

  return resolved;
}
