import { describe, expect, it } from "vitest";

import {
  CSV_LINE_TERMINATOR,
  UTF8_BOM,
  csvDocument,
  csvRow,
  escapeCsvField,
  isFormulaLike,
  neutraliseFormula,
} from "./csv";

describe("escapeCsvField", () => {
  it("passes plain text through unquoted", () => {
    expect(escapeCsvField("Acme Studio")).toBe("Acme Studio");
  });

  it("quotes a field containing a comma", () => {
    expect(escapeCsvField("Smith, Jones & Co.")).toBe('"Smith, Jones & Co."');
  });

  it("quotes and doubles an embedded double quote", () => {
    expect(escapeCsvField('12" monitor stand')).toBe('"12"" monitor stand"');
  });

  it("quotes a field containing a newline", () => {
    expect(escapeCsvField("Line one\nLine two")).toBe('"Line one\nLine two"');
  });

  it("quotes a field containing a carriage return", () => {
    expect(escapeCsvField("Line one\rLine two")).toBe('"Line one\rLine two"');
  });

  it("quotes a field with leading or trailing whitespace, so a reader cannot trim it silently", () => {
    expect(escapeCsvField("  padded  ")).toBe('"  padded  "');
  });

  it("renders null and undefined as an empty field", () => {
    expect(escapeCsvField(null)).toBe("");
    expect(escapeCsvField(undefined)).toBe("");
  });

  it("renders booleans and Dates as text", () => {
    expect(escapeCsvField(true)).toBe("true");
    expect(escapeCsvField(false)).toBe("false");
    expect(escapeCsvField(new Date("2026-04-14T00:00:00.000Z"))).toBe("2026-04-14T00:00:00.000Z");
  });

  it("refuses a non-finite number rather than writing NaN or Infinity", () => {
    expect(() => escapeCsvField(Number.NaN)).toThrow(TypeError);
    expect(() => escapeCsvField(Number.POSITIVE_INFINITY)).toThrow(TypeError);
  });

  describe("formula injection (OWASP CSV injection)", () => {
    it.each([
      ["=cmd|'/c calc'!A1", "'=cmd|'/c calc'!A1"],
      ["+1+1", "'+1+1"],
      ["-2+3+cmd|' /c calc'!A0", "'-2+3+cmd|' /c calc'!A0"],
      ["@SUM(1+1)", "'@SUM(1+1)"],
      ["\t=1+1", "'\t=1+1"],
    ])("neutralises %j with a leading apostrophe", (raw, expected) => {
      expect(neutraliseFormula(raw)).toBe(expected);
    });

    it("quotes a neutralised field because the guard changed the text", () => {
      // The field is now `'=cmd...`, which contains no comma/quote/newline —
      // it must still be quoted, or the change from raw input is invisible.
      expect(escapeCsvField("=cmd|'/c calc'!A1")).toBe('"\'=cmd|\'/c calc\'!A1"');
    });

    it("does not treat a plain negative number as a formula", () => {
      expect(isFormulaLike("-1250.00")).toBe(false);
      expect(isFormulaLike("-4")).toBe(false);
      expect(escapeCsvField(-1250)).toBe("-1250");
    });

    it("does not treat a plain positive integer amount as a formula", () => {
      expect(isFormulaLike("1250")).toBe(false);
    });

    it("still treats a non-numeric string that merely starts with '-' as a formula", () => {
      expect(isFormulaLike("-cmd|'/c calc'!A0")).toBe(true);
    });

    it("is idempotent — guarding an already-guarded field does nothing further", () => {
      const once = neutraliseFormula("=1+1");
      const twice = neutraliseFormula(once);
      expect(twice).toBe(once);
    });
  });
});

describe("csvRow", () => {
  it("joins fields with commas and terminates with CRLF", () => {
    expect(csvRow(["a", "b", "c"])).toBe(`a,b,c${CSV_LINE_TERMINATOR}`);
  });

  it("mixes quoted and unquoted fields correctly in one row", () => {
    expect(csvRow(["Acme", "Smith, Jones", 42, null])).toBe(
      `Acme,"Smith, Jones",42,${CSV_LINE_TERMINATOR}`,
    );
  });
});

describe("csvDocument", () => {
  it("starts with the UTF-8 BOM, then the header, then each row", () => {
    const doc = csvDocument(["id", "name"], [
      ["1", "Acme"],
      ["2", "=HYPERLINK(\"http://evil\")"],
    ]);

    expect(doc.startsWith(UTF8_BOM)).toBe(true);
    expect(doc).toBe(
      `${UTF8_BOM}id,name${CSV_LINE_TERMINATOR}1,Acme${CSV_LINE_TERMINATOR}2,"'=HYPERLINK(""http://evil"")"${CSV_LINE_TERMINATOR}`,
    );
  });

  it("produces an empty-but-valid document for zero rows", () => {
    expect(csvDocument(["id"], [])).toBe(`${UTF8_BOM}id${CSV_LINE_TERMINATOR}`);
  });
});
