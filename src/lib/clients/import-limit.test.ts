import { describe, expect, it } from "vitest";

import { MAX_IMPORT_BYTES, isWithinImportByteLimit, utf8ByteLength } from "./csv";

/**
 * The import ceiling is documented in *bytes*. `String.length` — and therefore
 * zod's `.max()` on a string — counts UTF-16 code units, which is why the check
 * measures the encoded payload instead.
 */
describe("import byte ceiling", () => {
  it("counts UTF-8 bytes, not characters", () => {
    expect(utf8ByteLength("abc")).toBe(3);
    // Two bytes per accented Latin character, three per CJK character.
    expect(utf8ByteLength("é")).toBe(2);
    expect(utf8ByteLength("東")).toBe(3);
    expect("東".length).toBe(1);
  });

  it("accepts a payload inside the ceiling", () => {
    expect(isWithinImportByteLimit("company,email\nAcme,acme@example.com\n")).toBe(true);
  });

  it("rejects a non-ASCII payload that would slip past a length check", () => {
    // Just over a third of the ceiling in characters, but past it in bytes —
    // the exact case a `.max(MAX_IMPORT_BYTES)` on the string would have let in.
    const cjk = "東".repeat(Math.floor(MAX_IMPORT_BYTES / 3) + 10);
    expect(cjk.length).toBeLessThan(MAX_IMPORT_BYTES);
    expect(utf8ByteLength(cjk)).toBeGreaterThan(MAX_IMPORT_BYTES);
    expect(isWithinImportByteLimit(cjk)).toBe(false);
  });

  it("rejects an oversized ASCII payload without encoding it twice", () => {
    expect(isWithinImportByteLimit("a".repeat(MAX_IMPORT_BYTES + 1))).toBe(false);
    expect(isWithinImportByteLimit("a".repeat(MAX_IMPORT_BYTES))).toBe(true);
  });
});
