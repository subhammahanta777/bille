/**
 * Receipt file rules: what may be uploaded, and what it is called.
 *
 * Pure, and deliberately free of *every* Node built-in — the upload form is a
 * client component and imports the size limit and the accepted types from here,
 * so a `node:path` import in this module would follow it into the browser
 * bundle. Path resolution lives next door in `./receipt-paths.ts`, and the I/O
 * that uses both is in `./storage.ts`.
 *
 * **The type of a file is decided by its bytes, not by its name or by the
 * browser's `Content-Type`.** Both of those are attacker-controlled: a script
 * renamed `receipt.png` arrives with `type: "image/png"` for free. Sniffing the
 * magic bytes and storing *that* is what makes serving the file back inline
 * safe later.
 */

/** 10 MB. A phone photo of a receipt is 2-4 MB; a scanned PDF less. */
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

/** The only content types a receipt may be, mapped to their file extension. */
export const ALLOWED_RECEIPT_MIME_TYPES = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
} as const;

export type ReceiptMimeType = keyof typeof ALLOWED_RECEIPT_MIME_TYPES;

/** `accept` attribute for the file input — a hint to the picker, never a check. */
export const RECEIPT_ACCEPT_ATTRIBUTE = Object.keys(ALLOWED_RECEIPT_MIME_TYPES).join(",");

export const RECEIPT_TYPES_DESCRIPTION = "PDF, JPEG, PNG, WebP or HEIC";

export class ReceiptStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReceiptStorageError";
  }
}

/* -------------------------------------------------------------------------- */
/* Content sniffing                                                           */
/* -------------------------------------------------------------------------- */

function matchesAt(bytes: Uint8Array, offset: number, signature: readonly number[]): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function ascii(text: string): number[] {
  return [...text].map((character) => character.charCodeAt(0));
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.length < offset + length) return "";
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

/** ISO base-media brands that mean "this is a HEIF still image". */
const HEIF_BRANDS = new Set([
  "heic",
  "heix",
  "heim",
  "heis",
  "hevc",
  "hevx",
  "hevm",
  "hevs",
  "mif1",
  "msf1",
]);

/**
 * The content type implied by the file's leading bytes, or null when it is not
 * one of the accepted types.
 */
export function sniffMimeType(bytes: Uint8Array): ReceiptMimeType | null {
  if (matchesAt(bytes, 0, ascii("%PDF-"))) return "application/pdf";
  if (matchesAt(bytes, 0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (matchesAt(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (matchesAt(bytes, 0, ascii("RIFF")) && asciiAt(bytes, 8, 4) === "WEBP") return "image/webp";
  if (asciiAt(bytes, 4, 4) === "ftyp" && HEIF_BRANDS.has(asciiAt(bytes, 8, 4))) return "image/heic";
  return null;
}

/* -------------------------------------------------------------------------- */
/* Validation                                                                 */
/* -------------------------------------------------------------------------- */

export type ReceiptValidation =
  | { ok: true; mimeType: ReceiptMimeType; extension: string; byteSize: number }
  | { ok: false; message: string };

/** "1.4 MB" — for the size-limit message, so the number means something. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) return `${kilobytes.toFixed(kilobytes < 10 ? 1 : 0)} KB`;
  return `${(kilobytes / 1024).toFixed(1)} MB`;
}

/**
 * Decides whether an uploaded file may become a receipt.
 *
 * `bytes` need only be the head of the file for sniffing, but `byteSize` must
 * be the true length — the size check is on the whole file.
 */
export function validateReceiptUpload(input: {
  byteSize: number;
  bytes: Uint8Array;
}): ReceiptValidation {
  const { byteSize, bytes } = input;

  if (!Number.isFinite(byteSize) || byteSize <= 0) {
    return { ok: false, message: "That receipt file is empty." };
  }

  if (byteSize > MAX_RECEIPT_BYTES) {
    return {
      ok: false,
      message: `Receipts must be ${formatBytes(MAX_RECEIPT_BYTES)} or smaller — that file is ${formatBytes(byteSize)}.`,
    };
  }

  const mimeType = sniffMimeType(bytes);
  if (!mimeType) {
    return {
      ok: false,
      message: `A receipt must be a ${RECEIPT_TYPES_DESCRIPTION} file. That file's contents are none of those.`,
    };
  }

  return {
    ok: true,
    mimeType,
    extension: ALLOWED_RECEIPT_MIME_TYPES[mimeType],
    byteSize,
  };
}

/* -------------------------------------------------------------------------- */
/* Naming                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Anything that is not a letter, digit, dot, dash, underscore or space. Unicode
 * letters are kept — "Café.pdf" is a perfectly good filename and the header
 * below can carry it.
 */
const UNSAFE_FILENAME_CHARACTERS = /[^\p{L}\p{N}._\- ]+/gu;

/**
 * Drops C0 controls and DEL.
 *
 * Written as a loop over code points rather than a regex with escapes: control
 * characters in a source file are exactly the sort of thing that survives one
 * copy-paste and breaks the next, and this is the function that decides whether
 * a CRLF can reach a response header.
 */
function stripControlCharacters(value: string): string {
  let result = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code >= 32 && code !== 127) result += character;
  }
  return result;
}

/** True for a printable ASCII character, i.e. one safe in a quoted header. */
function isPrintableAscii(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return code >= 32 && code <= 126;
}

/**
 * A display filename that is safe to store and to echo back in a header.
 *
 * The original name is metadata only — it never contributes to the path on
 * disk — but it still travels into a `Content-Disposition` header and onto the
 * page, so directory separators, control characters and leading dots go.
 */
export function sanitizeFilename(name: string, fallback = "receipt"): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = stripControlCharacters(base)
    .replace(UNSAFE_FILENAME_CHARACTERS, "_")
    .replace(/^\.+/, "")
    .trim();

  if (!cleaned) return fallback;
  return cleaned.length > 120 ? cleaned.slice(0, 120) : cleaned;
}

/**
 * Where a receipt lives inside the upload root, as a POSIX-style relative path.
 *
 * Sharded by the expense's year and month so a directory listing stays workable
 * after a few thousand receipts, and named by the attachment's uuid so the
 * user's filename can never influence the path (and two `receipt.pdf`s never
 * collide).
 */
export function receiptStoragePath(input: {
  attachmentId: string;
  expenseDate: string;
  extension: string;
}): string {
  const [year, month] = input.expenseDate.split("-");
  const safeYear = /^\d{4}$/.test(year ?? "") ? (year as string) : "0000";
  const safeMonth = /^\d{2}$/.test(month ?? "") ? (month as string) : "00";
  return `receipts/${safeYear}/${safeMonth}/${input.attachmentId}.${input.extension}`;
}

/**
 * `Content-Disposition` for serving a receipt back.
 *
 * Both spellings of the filename are emitted: a quoted ASCII fallback for old
 * clients and RFC 5987 `filename*` for everything else, so an accented name
 * survives. The quoted form can contain no quote, backslash or control
 * character, which is what stops a filename becoming a second header.
 */
export function contentDispositionValue(filename: string, inline = true): string {
  const safe = sanitizeFilename(filename);
  const asciiFallback = [...safe]
    .map((character) => {
      if (!isPrintableAscii(character)) return "_";
      return character === '"' || character === "\\" ? "_" : character;
    })
    .join("");

  return `${inline ? "inline" : "attachment"}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}
