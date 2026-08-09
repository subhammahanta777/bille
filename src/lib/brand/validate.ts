/**
 * Upload validation for brand assets (§5.1.1: "validated for file type and
 * size", §5.1.4: "validated and stored securely").
 *
 * The rule this module is built on: **the browser's `Content-Type` is a hint,
 * not evidence.** `file.type` is whatever the client chose to send, so it is
 * only ever compared against what the bytes actually are. Format is decided by
 * sniffing the leading bytes, dimensions come from decoding the header (sharp
 * for raster, the sanitiser's own parse for SVG), and the byte budget is applied
 * to the real length rather than the declared one.
 *
 * An SVG is validated by *rewriting* it — see `./svg.ts`. What comes back from
 * here is the sanitised markup, and that is what the caller stores. There is no
 * code path that stores the uploaded SVG bytes.
 *
 * Pure enough to unit-test: no database, no session, no `server-only`. sharp is
 * imported lazily so the size and format rules can be exercised without loading
 * a native module.
 */

import { createHash } from "node:crypto";

/** SHA-256 of the stored bytes, so a re-upload of the same file is detectable. */
export function checksumOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** PNG and JPEG carry the most weight; 2 MiB is generous for a logo. */
export const MAX_RASTER_BYTES = 2 * 1024 * 1024;
/** SVG is text and a logo is a few paths; anything larger is not a logo. */
export const MAX_SVG_BYTES = 512 * 1024;
/** Below this a "logo" is an artefact, and the PDF would print a smudge. */
export const MIN_DIMENSION_PX = 16;
export const MAX_DIMENSION_PX = 8000;
/** Guards against a decompression bomb with modest width and height claims. */
export const MAX_PIXELS = 40_000_000;

export const ACCEPTED_MIME_TYPES = ["image/png", "image/jpeg", "image/svg+xml"] as const;
export type BrandMimeType = (typeof ACCEPTED_MIME_TYPES)[number];

/** The `accept` attribute for the file input, kept next to the rule it mirrors. */
export const ACCEPT_ATTRIBUTE = ".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml";

export type BrandImageFormat = "png" | "jpeg" | "svg";

const FORMAT_MIME: Record<BrandImageFormat, BrandMimeType> = {
  png: "image/png",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
};

const FORMAT_EXTENSION: Record<BrandImageFormat, string> = {
  png: "png",
  jpeg: "jpg",
  svg: "svg",
};

/** Human-facing labels, used in error copy and the asset list. */
export const FORMAT_LABEL: Record<BrandImageFormat, string> = {
  png: "PNG",
  jpeg: "JPG",
  svg: "SVG",
};

/**
 * A rejected upload, with a message written for the person who chose the file.
 * Never contains a filesystem path or any part of the file's contents.
 */
export class BrandUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BrandUploadError";
  }
}

/* -------------------------------------------------------------------------- */
/* Format sniffing                                                            */
/* -------------------------------------------------------------------------- */

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((byte, index) => bytes[index] === byte);
}

/**
 * What the bytes actually are, ignoring the filename and the declared type.
 * Returns null for anything this application does not accept.
 */
export function detectImageFormat(bytes: Uint8Array): BrandImageFormat | null {
  if (startsWith(bytes, PNG_SIGNATURE)) return "png";
  if (startsWith(bytes, JPEG_SIGNATURE)) return "jpeg";

  // SVG has no magic number. It is XML, so the first markup token in the first
  // kilobyte has to be a declaration, a comment, a doctype or the root itself.
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 2048))
    .replace(/^﻿/, "")
    .trimStart();
  if (!head.startsWith("<")) return null;
  return /<svg[\s/>]/i.test(head) ? "svg" : null;
}

/** The byte budget for a format, as a number and as a sentence. */
export function maxBytesFor(format: BrandImageFormat): number {
  return format === "svg" ? MAX_SVG_BYTES : MAX_RASTER_BYTES;
}

function describeBytes(byteCount: number): string {
  return byteCount >= 1024 * 1024
    ? `${(byteCount / (1024 * 1024)).toFixed(byteCount % (1024 * 1024) === 0 ? 0 : 1)} MB`
    : `${Math.round(byteCount / 1024)} KB`;
}

/* -------------------------------------------------------------------------- */
/* The result                                                                 */
/* -------------------------------------------------------------------------- */

export interface ValidatedBrandUpload {
  /** Exactly the bytes to store — sanitised markup for SVG, unchanged for raster. */
  bytes: Uint8Array;
  format: BrandImageFormat;
  mimeType: BrandMimeType;
  /** File extension to store under, without the dot. */
  extension: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  checksum: string;
  /** Non-empty when an SVG had content stripped out of it. */
  removed: string[];
}

/* -------------------------------------------------------------------------- */
/* Validation                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Validate a raw byte string as a brand asset.
 *
 * `declaredType` is the browser's claim; it is only used to catch an obvious
 * mismatch, never to decide anything.
 */
export async function validateBrandBytes(
  input: Uint8Array,
  declaredType?: string | null,
): Promise<ValidatedBrandUpload> {
  if (input.byteLength === 0) {
    throw new BrandUploadError("That file is empty.");
  }

  const format = detectImageFormat(input);
  if (!format) {
    throw new BrandUploadError(
      "That file is not a PNG, JPG or SVG. Convert it and try again.",
    );
  }

  const declared = (declaredType ?? "").split(";")[0]?.trim().toLowerCase();
  if (declared && declared !== FORMAT_MIME[format] && declared !== "application/octet-stream") {
    throw new BrandUploadError(
      `That file says it is ${declared} but its contents are ${FORMAT_LABEL[format]}. Re-export it and try again.`,
    );
  }

  const limit = maxBytesFor(format);
  if (input.byteLength > limit) {
    throw new BrandUploadError(
      `${FORMAT_LABEL[format]} logos must be under ${describeBytes(limit)}. This one is ${describeBytes(input.byteLength)}.`,
    );
  }

  return format === "svg" ? validateSvg(input) : validateRaster(input, format);
}

/** Validate a `File` from a multipart form. */
export async function validateBrandUpload(file: File): Promise<ValidatedBrandUpload> {
  // Cheap rejection before the body is buffered into memory.
  if (file.size > MAX_RASTER_BYTES) {
    throw new BrandUploadError(
      `Logos must be under ${describeBytes(MAX_RASTER_BYTES)}. That file is ${describeBytes(file.size)}.`,
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  return validateBrandBytes(bytes, file.type);
}

async function validateSvg(input: Uint8Array): Promise<ValidatedBrandUpload> {
  const { sanitizeSvg, SvgRejectedError } = await import("./svg");

  const source = new TextDecoder("utf-8", { fatal: false }).decode(input);

  let sanitised;
  try {
    sanitised = sanitizeSvg(source);
  } catch (error) {
    if (error instanceof SvgRejectedError) throw new BrandUploadError(error.message);
    throw error;
  }

  if (sanitised.width === null || sanitised.height === null) {
    throw new BrandUploadError(
      "That SVG has no width, height or viewBox, so it cannot be scaled onto a document. Re-export it with a viewBox.",
    );
  }

  assertDimensions(sanitised.width, sanitised.height);

  const bytes = new TextEncoder().encode(sanitised.svg);
  if (bytes.byteLength > MAX_SVG_BYTES) {
    throw new BrandUploadError(`SVG logos must be under ${describeBytes(MAX_SVG_BYTES)}.`);
  }

  return {
    bytes,
    format: "svg",
    mimeType: FORMAT_MIME.svg,
    extension: FORMAT_EXTENSION.svg,
    byteSize: bytes.byteLength,
    width: sanitised.width,
    height: sanitised.height,
    checksum: checksumOf(bytes),
    removed: sanitised.removed,
  };
}

async function validateRaster(
  input: Uint8Array,
  format: Exclude<BrandImageFormat, "svg">,
): Promise<ValidatedBrandUpload> {
  const sharp = (await import("sharp")).default;

  let metadata;
  try {
    metadata = await sharp(input, { failOn: "error" }).metadata();
  } catch {
    throw new BrandUploadError("That image could not be read. Re-export it and try again.");
  }

  if (metadata.format !== format) {
    throw new BrandUploadError("That image could not be read. Re-export it and try again.");
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  assertDimensions(width, height);

  return {
    bytes: input,
    format,
    mimeType: FORMAT_MIME[format],
    extension: FORMAT_EXTENSION[format],
    byteSize: input.byteLength,
    width,
    height,
    checksum: checksumOf(input),
    removed: [],
  };
}

function assertDimensions(width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new BrandUploadError("That image has no usable size.");
  }
  if (width < MIN_DIMENSION_PX || height < MIN_DIMENSION_PX) {
    throw new BrandUploadError(
      `A logo must be at least ${MIN_DIMENSION_PX}×${MIN_DIMENSION_PX} pixels. This one is ${width}×${height}.`,
    );
  }
  if (width > MAX_DIMENSION_PX || height > MAX_DIMENSION_PX) {
    throw new BrandUploadError(
      `A logo may be at most ${MAX_DIMENSION_PX} pixels on a side. This one is ${width}×${height}.`,
    );
  }
  if (width * height > MAX_PIXELS) {
    throw new BrandUploadError("That image is too large to process.");
  }
}
