import { describe, expect, it } from "vitest";

import {
  buildImportRows,
  detectDelimiter,
  guessColumnMapping,
  missingRequiredFields,
  normaliseHeader,
  parseCsv,
  parseCsvRecords,
  parseCsvTable,
  summariseImportRows,
  type ColumnMapping,
} from "./csv";

describe("parseCsv", () => {
  it("splits a plain document into records and fields", () => {
    expect(parseCsv("a,b,c\n1,2,3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("keeps commas that live inside quoted fields", () => {
    expect(parseCsv('name,address\n"Acme, Ltd","1 High Street, London"')).toEqual([
      ["name", "address"],
      ["Acme, Ltd", "1 High Street, London"],
    ]);
  });

  it("unescapes doubled quotes", () => {
    expect(parseCsv('a\n"She said ""hello"""')).toEqual([["a"], ['She said "hello"']]);
  });

  it("treats a quote after text has started as a literal character", () => {
    expect(parseCsv('size\n5" pipe')).toEqual([["size"], ['5" pipe']]);
  });

  it("keeps a newline that is inside a quoted field", () => {
    expect(parseCsv('a,b\n"line one\nline two",x')).toEqual([
      ["a", "b"],
      ["line one\nline two", "x"],
    ]);
  });

  it("accepts CRLF, LF and lone CR line endings", () => {
    expect(parseCsv("a\r\n1\r\n2")).toEqual([["a"], ["1"], ["2"]]);
    expect(parseCsv("a\r1\r2")).toEqual([["a"], ["1"], ["2"]]);
    expect(parseCsv("a\n1\n2")).toEqual([["a"], ["1"], ["2"]]);
  });

  it("preserves empty fields, including trailing ones", () => {
    expect(parseCsv("a,b,c\n1,,3\n,,")).toEqual([
      ["a", "b", "c"],
      ["1", "", "3"],
    ]);
  });

  it("keeps a row whose only content is a quoted empty string distinct from a blank line", () => {
    expect(parseCsv('a,b\n"",x')).toEqual([
      ["a", "b"],
      ["", "x"],
    ]);
  });

  it("ignores blank lines and a trailing newline", () => {
    expect(parseCsv("a,b\n\n1,2\n\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("strips a UTF-8 byte-order mark", () => {
    expect(parseCsv("﻿name,email\nAcme,a@example.com")).toEqual([
      ["name", "email"],
      ["Acme", "a@example.com"],
    ]);
  });

  it("salvages a file whose final quoted field is never closed", () => {
    expect(parseCsv('a,b\n1,"unterminated')).toEqual([
      ["a", "b"],
      ["1", "unterminated"],
    ]);
  });

  it("does not trim whitespace inside fields", () => {
    expect(parseCsv("a,b\n  spaced  ,x")).toEqual([
      ["a", "b"],
      ["  spaced  ", "x"],
    ]);
  });

  it("honours an alternative delimiter", () => {
    expect(parseCsv('a;b\n"x;y";z', ";")).toEqual([
      ["a", "b"],
      ["x;y", "z"],
    ]);
  });

  it("returns nothing for an empty document", () => {
    expect(parseCsv("")).toEqual([]);
    expect(parseCsv("\n\n")).toEqual([]);
  });
});

describe("parseCsvRecords", () => {
  it("reports the source line each record starts on", () => {
    const records = parseCsvRecords("a,b\n1,2\n\n3,4");
    expect(records.map((record) => record.line)).toEqual([1, 2, 4]);
  });

  it("counts the lines a multi-line quoted field spans", () => {
    const records = parseCsvRecords('a,b\n"one\ntwo",x\n9,9');
    expect(records.map((record) => record.line)).toEqual([1, 2, 4]);
  });
});

describe("detectDelimiter", () => {
  it("finds the delimiter used by the header", () => {
    expect(detectDelimiter("a,b,c\n1,2,3")).toBe(",");
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(detectDelimiter("a\tb\tc")).toBe("\t");
    expect(detectDelimiter("a|b|c")).toBe("|");
  });

  it("ignores delimiters inside quoted headers", () => {
    expect(detectDelimiter('"a;b;c;d";x')).toBe(";");
    expect(detectDelimiter('"a;b;c;d",x,y')).toBe(",");
  });

  it("falls back to a comma when there is nothing to go on", () => {
    expect(detectDelimiter("singlecolumn")).toBe(",");
    expect(detectDelimiter("")).toBe(",");
  });
});

describe("parseCsvTable", () => {
  it("separates headers from data rows and pads short rows", () => {
    const table = parseCsvTable("Company,Email,Phone\nAcme,a@example.com\nBeta,b@example.com,0207");

    expect(table.headers).toEqual(["Company", "Email", "Phone"]);
    expect(table.rows).toEqual([
      ["Acme", "a@example.com", ""],
      ["Beta", "b@example.com", "0207"],
    ]);
    expect(table.lineNumbers).toEqual([2, 3]);
  });

  it("truncates rows that are wider than the header", () => {
    const table = parseCsvTable("a,b\n1,2,3");
    expect(table.rows).toEqual([["1", "2"]]);
  });

  it("trims header labels", () => {
    expect(parseCsvTable(" Company Name , Email \nAcme,a@example.com").headers).toEqual([
      "Company Name",
      "Email",
    ]);
  });

  it("auto-detects the delimiter when none is given", () => {
    expect(parseCsvTable("a;b\n1;2").headers).toEqual(["a", "b"]);
  });

  it("returns an empty table for an empty document", () => {
    expect(parseCsvTable("")).toEqual({ headers: [], rows: [], lineNumbers: [] });
  });
});

describe("normaliseHeader", () => {
  it("folds case and drops punctuation", () => {
    expect(normaliseHeader("Company Name")).toBe("companyname");
    expect(normaliseHeader(" VAT / Tax No. ")).toBe("vattaxno");
  });
});

describe("guessColumnMapping", () => {
  it("maps common header spellings", () => {
    const mapping = guessColumnMapping([
      "Company Name",
      "Contact",
      "Email address",
      "Telephone",
      "Postcode",
    ]);

    expect(mapping.companyName).toBe(0);
    expect(mapping.contactPerson).toBe(1);
    expect(mapping.email).toBe(2);
    expect(mapping.phone).toBe(3);
    expect(mapping.billingPostalCode).toBe(4);
  });

  it("maps Billdu's 'Business name' export header", () => {
    const mapping = guessColumnMapping(["Business name", "Contact person", "E-mails"]);
    expect(mapping.companyName).toBe(0);
  });

  it("never assigns one column to two fields", () => {
    const mapping = guessColumnMapping(["Company", "Company number"]);
    expect(mapping.companyName).toBe(0);
    expect(mapping.registrationNumber).toBe(1);
  });

  it("prefers an exact field-key match over an alias", () => {
    const mapping = guessColumnMapping(["Name", "companyName"]);
    expect(mapping.companyName).toBe(1);
  });

  it("leaves unknown headers unmapped", () => {
    const mapping = guessColumnMapping(["Nonsense", "Company"]);
    expect(mapping.companyName).toBe(1);
    expect(Object.values(mapping)).not.toContain(0);
  });

  it("reports which required fields are still unmapped", () => {
    expect(missingRequiredFields(guessColumnMapping(["Email"]))).toEqual(["companyName"]);
    expect(missingRequiredFields(guessColumnMapping(["Company", "Email"]))).toEqual([]);
  });
});

describe("buildImportRows", () => {
  const mapping: ColumnMapping = { companyName: 0, email: 1, currency: 2 };

  it("validates each row independently", () => {
    const table = parseCsvTable(
      ["Company,Email,Currency", "Acme Ltd,acme@example.com,gbp", ",nobody@example.com,GBP"].join(
        "\n",
      ),
    );

    const rows = buildImportRows(table, mapping);

    expect(rows).toHaveLength(2);
    expect(rows[0]!.status).toBe("valid");
    expect(rows[0]!.data).toMatchObject({
      companyName: "Acme Ltd",
      email: "acme@example.com",
      // Normalised on the way in, so the stored code is always upper case.
      currency: "GBP",
    });

    expect(rows[1]!.status).toBe("invalid");
    expect(rows[1]!.errors.join(" ")).toContain("Company name");
  });

  it("reports the row and file line so a failure can be found in the spreadsheet", () => {
    const table = parseCsvTable("Company,Email,Currency\n\nAcme,not-an-email,GBP");
    const [row] = buildImportRows(table, mapping);

    expect(row!.index).toBe(1);
    expect(row!.lineNumber).toBe(3);
    expect(row!.status).toBe("invalid");
    expect(row!.errors[0]).toContain("valid email");
  });

  it("rejects a second row that reuses an email already seen in the file", () => {
    const table = parseCsvTable(
      ["Company,Email,Currency", "Acme,dup@example.com,GBP", "Beta,DUP@example.com,GBP"].join("\n"),
    );

    const rows = buildImportRows(table, mapping);

    expect(rows[0]!.status).toBe("valid");
    expect(rows[1]!.status).toBe("invalid");
    expect(rows[1]!.errors[0]).toContain("Duplicate email");
  });

  it("fails every row when a required field is not mapped", () => {
    const table = parseCsvTable("Email\na@example.com");
    const rows = buildImportRows(table, { email: 0 });

    expect(rows[0]!.status).toBe("invalid");
    expect(rows[0]!.errors[0]).toContain("not mapped");
  });

  it("ignores unmapped columns entirely", () => {
    const table = parseCsvTable("Company,Secret\nAcme,shhh");
    const [row] = buildImportRows(table, { companyName: 0 });

    expect(row!.status).toBe("valid");
    expect(row!.values).toEqual({ companyName: "Acme" });
  });

  it("summarises the outcome", () => {
    const table = parseCsvTable("Company,Email,Currency\nAcme,a@example.com,GBP\n,b@example.com,GBP");
    expect(summariseImportRows(buildImportRows(table, mapping))).toEqual({
      total: 2,
      valid: 1,
      invalid: 1,
    });
  });

  it("handles a realistic export with quoted addresses and blank cells", () => {
    const csv = [
      'Company Name,Contact,Email,Phone,Address,City,Postcode,Country,VAT',
      '"Acme, Ltd",Jane Smith,jane@acme.test,+44 20 7946 0000,"1 High Street, Unit 4",London,SW1A 1AA,GB,GB123456789',
      'Beta Works,,,,,,,,',
    ].join("\r\n");

    const table = parseCsvTable(csv);
    const rows = buildImportRows(table, guessColumnMapping(table.headers));

    expect(rows).toHaveLength(2);
    expect(rows[0]!.status).toBe("valid");
    expect(rows[0]!.data).toMatchObject({
      companyName: "Acme, Ltd",
      contactPerson: "Jane Smith",
      billingAddressLine1: "1 High Street, Unit 4",
      billingPostalCode: "SW1A 1AA",
      billingCountry: "GB",
      taxNumber: "GB123456789",
    });
    expect(rows[1]!.status).toBe("valid");
    expect(rows[1]!.data).toMatchObject({ companyName: "Beta Works" });
    expect(rows[1]!.data?.email).toBeUndefined();
  });
});
