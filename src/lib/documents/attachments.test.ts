import { describe, expect, it } from "vitest";

import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_BYTES,
  validateAttachmentUpload,
} from "./attachments";

/** Builds a file head from a byte signature plus filler. */
function head(signature: readonly number[], length = 64): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set(signature, 0);
  return bytes;
}

function asciiBytes(text: string, length = 64): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index);
  }
  return bytes;
}

const JPEG = head([0xff, 0xd8, 0xff, 0xe0]);
const PNG = head([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF = asciiBytes("%PDF-1.7");
const WEBP = asciiBytes("RIFF____WEBPVP8 ");

describe("validateAttachmentUpload", () => {
  it("accepts a JPEG", () => {
    const result = validateAttachmentUpload({ byteSize: JPEG.byteLength, bytes: JPEG });
    expect(result).toEqual({
      ok: true,
      mimeType: "image/jpeg",
      extension: ALLOWED_ATTACHMENT_MIME_TYPES["image/jpeg"],
      byteSize: JPEG.byteLength,
    });
  });

  it("accepts a PNG", () => {
    const result = validateAttachmentUpload({ byteSize: PNG.byteLength, bytes: PNG });
    expect(result.ok).toBe(true);
    expect(result.ok && result.mimeType).toBe("image/png");
  });

  it("rejects a PDF — §4.2 scopes document attachments to JPG/PNG only", () => {
    const result = validateAttachmentUpload({ byteSize: PDF.byteLength, bytes: PDF });
    expect(result.ok).toBe(false);
  });

  it("rejects a format a receipt would accept but an attachment will not (WebP)", () => {
    const result = validateAttachmentUpload({ byteSize: WEBP.byteLength, bytes: WEBP });
    expect(result.ok).toBe(false);
  });

  it("rejects an empty file", () => {
    const bytes = new Uint8Array(0);
    const result = validateAttachmentUpload({ byteSize: 0, bytes });
    expect(result.ok).toBe(false);
  });

  it("rejects a file over the size limit", () => {
    const result = validateAttachmentUpload({
      byteSize: MAX_ATTACHMENT_BYTES + 1,
      bytes: JPEG,
    });
    expect(result.ok).toBe(false);
  });

  it("is not fooled by a renamed file — content, not name, decides the type", () => {
    // A script's bytes named like an image must still be rejected: the whole
    // point of sniffing is that neither the filename nor the browser-supplied
    // Content-Type is trustworthy.
    const script = asciiBytes("#!/bin/sh\necho pwned");
    const result = validateAttachmentUpload({ byteSize: script.byteLength, bytes: script });
    expect(result.ok).toBe(false);
  });
});
