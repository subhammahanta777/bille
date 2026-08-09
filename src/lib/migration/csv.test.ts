import { describe, expect, it } from "vitest";

import {
  DEFAULT_DELIMITER,
  EMPTY_TABLE,
  detectDelimiter,
  isDelimiter,
  isWithinMigrationByteLimit,
  MAX_MIGRATION_BYTES,
  normaliseHeader,
  readRecords,
  readRows,
  readTable,
  stripBom,
  utf8ByteLength,
} from "./csv";

const BOM = "﻿";

describe("readRows — the basics", () => {
  it("splits a plain document into rows and fields", () => {
    expect(readRows("a,b,c\n1,2,3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("keeps empty cells as empty strings", () => {
    expect(readRows("a,,c")).toEqual([["a", "", "c"]]);
  });

  it("keeps a trailing empty cell", () => {
    expect(readRows("a,b,")).toEqual([["a", "b", ""]]);
  });

  it("keeps a leading empty cell", () => {
    expect(readRows(",b,c")).toEqual([["", "b", "c"]]);
  });

  it("drops entirely blank lines, including the one a trailing newline makes", () => {
    expect(readRows("a,b\n\n\nc,d\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("drops a line of nothing but whitespace", () => {
    expect(readRows("a,b\n   ,  \nc,d")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("returns nothing for an empty document", () => {
    expect(readRows("")).toEqual([]);
  });

  it("honours an alternative delimiter", () => {
    expect(readRows("a;b;c", ";")).toEqual([["a", "b", "c"]]);
    expect(readRows("a\tb\tc", "\t")).toEqual([["a", "b", "c"]]);
    expect(readRows("a|b|c", "|")).toEqual([["a", "b", "c"]]);
  });
});

describe("readRows — quoted fields", () => {
  it("unwraps a quoted field", () => {
    expect(readRows('"Acme Ltd",2')).toEqual([["Acme Ltd", "2"]]);
  });

  it("keeps a delimiter that appears inside quotes", () => {
    expect(readRows('"Acme, Ltd",2')).toEqual([["Acme, Ltd", "2"]]);
  });

  it("keeps several delimiters inside one quoted field", () => {
    expect(readRows('"a,b,c,d",e')).toEqual([["a,b,c,d", "e"]]);
  });

  it("keeps the alternative delimiter inside quotes too", () => {
    expect(readRows('"Acme; Ltd";2', ";")).toEqual([["Acme; Ltd", "2"]]);
  });

  it("collapses a doubled quote to one literal quote", () => {
    expect(readRows('"He said ""hello""",x')).toEqual([['He said "hello"', "x"]]);
  });

  it("treats a quote that opens mid-field as data, not syntax", () => {
    expect(readRows('5" pipe,2')).toEqual([['5" pipe', "2"]]);
  });

  it("keeps whitespace inside a quoted field", () => {
    expect(readRows('"  padded  ",x')).toEqual([["  padded  ", "x"]]);
  });

  it("reads an empty quoted field as an empty string", () => {
    expect(readRows('a,"",c')).toEqual([["a", "", "c"]]);
  });

  it("salvages an unterminated quoted field at end of file", () => {
    expect(readRows('a,"unterminated')).toEqual([["a", "unterminated"]]);
  });
});

describe("readRows — newlines inside quoted fields", () => {
  it("keeps an LF newline inside a quoted field", () => {
    expect(readRows('name,address\n"Acme","12 High St\nLondon"')).toEqual([
      ["name", "address"],
      ["Acme", "12 High St\nLondon"],
    ]);
  });

  it("keeps a CRLF newline inside a quoted field", () => {
    expect(readRows('"line one\r\nline two",x')).toEqual([["line one\r\nline two", "x"]]);
  });

  it("keeps several newlines inside one field", () => {
    expect(readRows('"a\nb\nc",x')).toEqual([["a\nb\nc", "x"]]);
  });

  it("does not treat a quoted newline as a record terminator", () => {
    expect(readRows('"a\nb"\n"c\nd"')).toEqual([["a\nb"], ["c\nd"]]);
  });
});

describe("readRows — line terminators", () => {
  it("accepts CRLF", () => {
    expect(readRows("a,b\r\nc,d")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("accepts a lone CR", () => {
    expect(readRows("a,b\rc,d")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("accepts a file that mixes terminators", () => {
    expect(readRows("a\r\nb\rc\nd")).toEqual([["a"], ["b"], ["c"], ["d"]]);
  });
});

describe("readRecords — line numbers", () => {
  it("numbers records from one", () => {
    expect(readRecords("h\na\nb").map((r) => r.line)).toEqual([1, 2, 3]);
  });

  it("counts blank lines even though it drops them", () => {
    expect(readRecords("h\n\n\nb").map((r) => r.line)).toEqual([1, 4]);
  });

  it("counts the newlines embedded inside a quoted field", () => {
    const records = readRecords('h\n"a\nb\nc"\nlast');
    expect(records.map((r) => r.line)).toEqual([1, 2, 5]);
  });

  it("reports the line a record starts on, not the one it ends on", () => {
    const [, second] = readRecords('h\n"multi\nline"');
    expect(second?.line).toBe(2);
  });
});

describe("stripBom", () => {
  it("removes a leading byte-order mark", () => {
    expect(stripBom(`${BOM}number,total`)).toBe("number,total");
  });

  it("leaves a document without one alone", () => {
    expect(stripBom("number,total")).toBe("number,total");
  });

  it("removes only the first one", () => {
    expect(stripBom(`${BOM}a${BOM}b`)).toBe(`a${BOM}b`);
  });
});

describe("readTable", () => {
  it("strips a BOM off the first header so aliases still match", () => {
    const table = readTable(`${BOM}Invoice number,Total\nINV-001,1200`);
    expect(table.headers).toEqual(["Invoice number", "Total"]);
    expect(table.rows).toEqual([["INV-001", "1200"]]);
  });

  it("would not match the first header if the BOM survived", () => {
    const table = readTable(`${BOM}number,total\nINV-001,1200`);
    expect(normaliseHeader(table.headers[0]!)).toBe("number");
  });

  it("trims header whitespace", () => {
    expect(readTable("  number  , total \nx,1").headers).toEqual(["number", "total"]);
  });

  it("pads a short row to the header width", () => {
    expect(readTable("a,b,c\n1,2").rows).toEqual([["1", "2", ""]]);
  });

  it("truncates a long row to the header width", () => {
    expect(readTable("a,b\n1,2,3,4").rows).toEqual([["1", "2"]]);
  });

  it("records the source line of every data row", () => {
    const table = readTable('a,b\n1,2\n\n"3\n4",5');
    expect(table.lineNumbers).toEqual([2, 4]);
  });

  it("returns the empty table for an empty document", () => {
    expect(readTable("")).toEqual(EMPTY_TABLE);
  });

  it("returns a header with no rows when only a header is present", () => {
    const table = readTable("a,b\n");
    expect(table.headers).toEqual(["a", "b"]);
    expect(table.rows).toEqual([]);
  });

  it("detects the delimiter when none is given", () => {
    expect(readTable("a;b;c\n1;2;3").headers).toEqual(["a", "b", "c"]);
  });
});

describe("detectDelimiter", () => {
  it("picks the comma for a comma-separated header", () => {
    expect(detectDelimiter("a,b,c\n1,2,3")).toBe(",");
  });

  it("picks the semicolon for a European export", () => {
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
  });

  it("picks the tab for a tab-separated export", () => {
    expect(detectDelimiter("a\tb\tc")).toBe("\t");
  });

  it("ignores delimiters that only appear inside quotes", () => {
    expect(detectDelimiter('"a;b;c;d";x')).toBe(";");
    expect(detectDelimiter('"a;b;c;d",x')).toBe(",");
  });

  it("looks at the header line only", () => {
    expect(detectDelimiter("a,b\n1;2;3;4;5")).toBe(",");
  });

  it("falls back to the comma when the header has no delimiter at all", () => {
    expect(detectDelimiter("single")).toBe(DEFAULT_DELIMITER);
  });

  it("sees past a BOM", () => {
    expect(detectDelimiter(`${BOM}a;b;c`)).toBe(";");
  });
});

describe("normaliseHeader", () => {
  it("lowercases and drops punctuation and spaces", () => {
    expect(normaliseHeader("Invoice Number")).toBe("invoicenumber");
    expect(normaliseHeader("Invoice_No.")).toBe("invoiceno");
    expect(normaliseHeader("  Total (GBP) ")).toBe("totalgbp");
  });
});

describe("size limits", () => {
  it("measures multi-byte characters as bytes, not code units", () => {
    expect(utf8ByteLength("é")).toBe(2);
    expect(utf8ByteLength("日")).toBe(3);
    expect("é".length).toBe(1);
  });

  it("accepts a small document", () => {
    expect(isWithinMigrationByteLimit("a,b\n1,2")).toBe(true);
  });

  it("refuses a document past the byte ceiling", () => {
    expect(isWithinMigrationByteLimit("a".repeat(MAX_MIGRATION_BYTES + 1))).toBe(false);
  });

  it("refuses a document that is only over the ceiling once encoded", () => {
    const halfway = "é".repeat(Math.floor(MAX_MIGRATION_BYTES * 0.6));
    expect(halfway.length).toBeLessThan(MAX_MIGRATION_BYTES);
    expect(isWithinMigrationByteLimit(halfway)).toBe(false);
  });
});

describe("isDelimiter", () => {
  it("recognises the supported set and nothing else", () => {
    expect(isDelimiter(",")).toBe(true);
    expect(isDelimiter("\t")).toBe(true);
    expect(isDelimiter(":")).toBe(false);
    expect(isDelimiter(undefined)).toBe(false);
  });
});
