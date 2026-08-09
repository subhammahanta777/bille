import path from "node:path";

import { describe, expect, it } from "vitest";

import { resolveStoredPath } from "./receipt-paths";
import {
  MAX_RECEIPT_BYTES,
  ReceiptStorageError,
  contentDispositionValue,
  formatBytes,
  receiptStoragePath,
  sanitizeFilename,
  sniffMimeType,
  validateReceiptUpload,
} from "./receipts";

/** Builds a file head from a byte signature plus filler. */
function head(signature: readonly number[], length = 64): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set(signature, 0);
  return bytes;
}

/** Same, from text. Underscores stand in for a container's filler bytes. */
function asciiBytes(text: string, length = 64): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index);
  }
  return bytes;
}

/* Characters spelled by code point, so the test never depends on how this file
 * is encoded or normalised on disk. */
const NUL = String.fromCharCode(0);
const LF = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const E_ACUTE = String.fromCharCode(233);

const PDF = asciiBytes("%PDF-1.7");
const JPEG = head([0xff, 0xd8, 0xff, 0xe0]);
const PNG = head([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// The container tag sits at offset 8 for RIFF and offset 4 for ISO base media.
const WEBP = asciiBytes("RIFF____WEBPVP8 ");
const HEIC = asciiBytes("____ftypheic____");

describe("sniffMimeType", () => {
  it("identifies each accepted format from its magic bytes", () => {
    expect(sniffMimeType(PDF)).toBe("application/pdf");
    expect(sniffMimeType(JPEG)).toBe("image/jpeg");
    expect(sniffMimeType(PNG)).toBe("image/png");
    expect(sniffMimeType(WEBP)).toBe("image/webp");
    expect(sniffMimeType(HEIC)).toBe("image/heic");
  });

  it("rejects content that is not one of them", () => {
    // A shell script, a zip, an empty file: none of these is a receipt.
    expect(sniffMimeType(asciiBytes("#!/bin/sh"))).toBeNull();
    expect(sniffMimeType(head([0x50, 0x4b, 0x03, 0x04]))).toBeNull();
    expect(sniffMimeType(new Uint8Array(0))).toBeNull();
  });

  it("is not fooled by a RIFF container that is not WebP", () => {
    expect(sniffMimeType(asciiBytes("RIFF____WAVEfmt "))).toBeNull();
  });

  it("is not fooled by an ISO container that is not a HEIF still", () => {
    expect(sniffMimeType(asciiBytes("____ftypisom____"))).toBeNull();
  });
});

describe("validateReceiptUpload", () => {
  it("accepts a real PDF and reports its extension", () => {
    const result = validateReceiptUpload({ byteSize: PDF.byteLength, bytes: PDF });
    expect(result).toMatchObject({ ok: true, mimeType: "application/pdf", extension: "pdf" });
  });

  it("rejects an empty file", () => {
    expect(validateReceiptUpload({ byteSize: 0, bytes: new Uint8Array(0) }).ok).toBe(false);
  });

  it("rejects a file over the size limit, and says how big it was", () => {
    const result = validateReceiptUpload({ byteSize: MAX_RECEIPT_BYTES + 1, bytes: PNG });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("10.0 MB");
  });

  it("rejects a script the browser would have declared an image", () => {
    const disguised = asciiBytes("<?php system($_GET[1]); ?>");
    expect(validateReceiptUpload({ byteSize: disguised.byteLength, bytes: disguised }).ok).toBe(
      false,
    );
  });
});

describe("sanitizeFilename", () => {
  it("strips directory traversal out of the display name", () => {
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename("..\\..\\windows\\system32")).toBe("system32");
  });

  it("keeps ordinary names, including accented ones", () => {
    const name = `Caf${E_ACUTE} receipt.pdf`;
    expect(sanitizeFilename(name)).toBe(name);
    expect(sanitizeFilename("invoice-2026_08.png")).toBe("invoice-2026_08.png");
  });

  it("removes control characters and leading dots", () => {
    expect(sanitizeFilename(`re${NUL}ce${LF}ipt.pdf`)).toBe("receipt.pdf");
    expect(sanitizeFilename(".hidden.pdf")).toBe("hidden.pdf");
  });

  it("falls back when nothing usable is left", () => {
    expect(sanitizeFilename("")).toBe("receipt");
    expect(sanitizeFilename("///")).toBe("receipt");
  });

  it("caps the length", () => {
    expect(sanitizeFilename("a".repeat(400))).toHaveLength(120);
  });
});

describe("receiptStoragePath", () => {
  it("shards by year and month and names by attachment id", () => {
    expect(
      receiptStoragePath({
        attachmentId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
        expenseDate: "2026-08-09",
        extension: "pdf",
      }),
    ).toBe("receipts/2026/08/3f2504e0-4f89-41d3-9a0c-0305e82c3301.pdf");
  });

  it("never lets a malformed date shape the path", () => {
    expect(
      receiptStoragePath({
        attachmentId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
        expenseDate: "../../etc",
        extension: "png",
      }),
    ).toBe("receipts/0000/00/3f2504e0-4f89-41d3-9a0c-0305e82c3301.png");
  });
});

describe("resolveStoredPath", () => {
  const root = path.resolve("/srv/bille/uploads");

  it("resolves a stored path inside the root", () => {
    expect(resolveStoredPath(root, "receipts/2026/08/file.pdf")).toBe(
      path.join(root, "receipts/2026/08/file.pdf"),
    );
  });

  it("refuses to climb out of the root", () => {
    expect(() => resolveStoredPath(root, "../../etc/passwd")).toThrow(ReceiptStorageError);
    expect(() => resolveStoredPath(root, "receipts/../../secrets")).toThrow(ReceiptStorageError);
  });

  it("refuses an absolute path, the bare root, and a null byte", () => {
    expect(() => resolveStoredPath(root, "/etc/passwd")).toThrow(ReceiptStorageError);
    expect(() => resolveStoredPath(root, "")).toThrow(ReceiptStorageError);
    expect(() => resolveStoredPath(root, `receipts/${NUL}.pdf`)).toThrow(ReceiptStorageError);
  });
});

describe("contentDispositionValue", () => {
  it("emits both an ASCII fallback and the UTF-8 spelling", () => {
    const value = contentDispositionValue(`Caf${E_ACUTE} receipt.pdf`);
    expect(value).toContain('inline; filename="Caf_ receipt.pdf"');
    expect(value).toContain("filename*=UTF-8''Caf%C3%A9%20receipt.pdf");
  });

  it("cannot be used to smuggle a second header line in", () => {
    const value = contentDispositionValue(`evil";${CR}${LF}X-Injected: 1`);
    expect(value).not.toContain(CR);
    expect(value).not.toContain(LF);
    // The quoted parameter is still well formed: nothing broke out of it.
    expect(value).toMatch(/^inline; filename="[^"]*"; filename\*=UTF-8''/);
  });
});

describe("formatBytes", () => {
  it("reads at a human scale", () => {
    expect(formatBytes(512)).toBe("512 bytes");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(MAX_RECEIPT_BYTES)).toBe("10.0 MB");
  });
});
