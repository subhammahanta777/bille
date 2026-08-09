/**
 * Document attachment rules: what may be uploaded to an invoice/estimate/etc.
 *
 * §4.2 scopes this to "image attachments (JPG, PNG)" — narrower than an expense
 * receipt (which also takes a PDF). Rather than re-implement byte sniffing,
 * filename sanitising and the size-limit message, this reuses the expense
 * receipt module's — the "trust the bytes, not the name" reasoning documented
 * there applies unchanged — and just narrows the accepted set to images.
 *
 * Pure, and free of Node built-ins for the same reason `receipts.ts` is: the
 * upload form is a client component.
 */

import {
  MAX_RECEIPT_BYTES,
  formatBytes,
  sanitizeFilename,
  sniffMimeType,
} from "@/lib/expenses/receipts";

export { formatBytes, sanitizeFilename };

/** Same ceiling as a receipt — a phone photo of a printed invoice is a few MB. */
export const MAX_ATTACHMENT_BYTES = MAX_RECEIPT_BYTES;

export const ALLOWED_ATTACHMENT_MIME_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
} as const;

export type AttachmentMimeType = keyof typeof ALLOWED_ATTACHMENT_MIME_TYPES;

/** `accept` attribute for the file input — a hint to the picker, never a check. */
export const ATTACHMENT_ACCEPT_ATTRIBUTE = Object.keys(ALLOWED_ATTACHMENT_MIME_TYPES).join(",");

export const ATTACHMENT_TYPES_DESCRIPTION = "JPG or PNG";

export class AttachmentStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AttachmentStorageError";
  }
}

export type AttachmentValidation =
  | { ok: true; mimeType: AttachmentMimeType; extension: string; byteSize: number }
  | { ok: false; message: string };

/**
 * Decides whether an uploaded file may become a document attachment.
 *
 * `bytes` need only be the head of the file for sniffing, but `byteSize` must
 * be the true length — the size check is on the whole file.
 */
export function validateAttachmentUpload(input: {
  byteSize: number;
  bytes: Uint8Array;
}): AttachmentValidation {
  const { byteSize, bytes } = input;

  if (!Number.isFinite(byteSize) || byteSize <= 0) {
    return { ok: false, message: "That file is empty." };
  }

  if (byteSize > MAX_ATTACHMENT_BYTES) {
    return {
      ok: false,
      message: `Attachments must be ${formatBytes(MAX_ATTACHMENT_BYTES)} or smaller — that file is ${formatBytes(byteSize)}.`,
    };
  }

  const sniffed = sniffMimeType(bytes);
  const mimeType =
    sniffed && sniffed in ALLOWED_ATTACHMENT_MIME_TYPES ? (sniffed as AttachmentMimeType) : null;
  if (!mimeType) {
    return {
      ok: false,
      message: `An attachment must be a ${ATTACHMENT_TYPES_DESCRIPTION} file. That file's contents are neither.`,
    };
  }

  return {
    ok: true,
    mimeType,
    extension: ALLOWED_ATTACHMENT_MIME_TYPES[mimeType],
    byteSize,
  };
}
