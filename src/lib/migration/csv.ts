/**
 * The delimited-text reader behind the migration importer (§8 — "the business
 * should export all current clients and issued documents … the new system must
 * be populated with this historical data").
 *
 * Written by hand rather than pulled from a package, and kept **pure** (no
 * database, no `server-only`, no `next/*`) so the identical code runs in the
 * browser to draw the column-mapping table and on the server to re-read the
 * file before anything is written. The browser's parse is a convenience; the
 * server never trusts it and always re-derives the rows itself.
 *
 * What a real accounting export throws at a parser, and what this handles:
 *
 *  - **A UTF-8 BOM** on the first header. Excel writes one by default, and a
 *    header of `﻿Invoice number` matches no alias, so the whole mapping
 *    silently fails. Stripped once, at the front of the document only.
 *  - **Quoted fields** containing the delimiter, doubled quotes (`""` → `"`),
 *    and **literal newlines** — a multi-line address in one cell is normal.
 *  - **A quote that opens mid-field** (`5" pipe`), which is data, not syntax.
 *    Quoting is only special at the very start of a field.
 *  - **CRLF, LF and lone CR** record terminators, mixed within one file.
 *  - **Ragged rows**: `readRecords` returns them exactly as written so a caller
 *    can distinguish "the cell was blank" from "the row stopped early";
 *    `readTable` pads them to the header width.
 *  - **An unterminated quote** at end of file: the partial record is kept
 *    rather than discarded, because a truncated export should still migrate
 *    every row that did arrive.
 *
 * Line numbers travel with every record. The import report has to be able to
 * say "row 214 of your file", and reconstructing that in a second pass would
 * mean two state machines that must agree about blank lines and embedded
 * newlines. There is only ever one scan here.
 */

/* -------------------------------------------------------------------------- */
/* Ceilings                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Ceilings on a single migration run. They live in this pure module rather than
 * beside the Server Action because a `"use server"` file may only export async
 * functions — a `const` there is a build error, not a lint nit.
 */
export const MAX_MIGRATION_BYTES = 8_000_000;
export const MAX_MIGRATION_ROWS = 5_000;

/**
 * Size of `value` in UTF-8 **bytes**, the unit `MAX_MIGRATION_BYTES` is stated
 * in. `String.length` (and therefore zod's `.max()`) counts UTF-16 code units,
 * so a file of accented European or CJK names would slip two to three times the
 * intended payload past a limit whose name says bytes.
 */
export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function isWithinMigrationByteLimit(value: string): boolean {
  // One UTF-16 code unit is never fewer than one UTF-8 byte, so anything past
  // the ceiling in code units is past it in bytes — a 40 MB paste is refused
  // without ever being encoded.
  if (value.length > MAX_MIGRATION_BYTES) return false;
  return utf8ByteLength(value) <= MAX_MIGRATION_BYTES;
}

/* -------------------------------------------------------------------------- */
/* Delimiters                                                                 */
/* -------------------------------------------------------------------------- */

/** Delimiters the reader recognises, most likely first. */
export const DELIMITERS = [",", ";", "\t", "|"] as const;
export type Delimiter = (typeof DELIMITERS)[number];

export const DEFAULT_DELIMITER: Delimiter = ",";

export const DELIMITER_LABELS: Record<Delimiter, string> = {
  ",": "Comma  ,",
  ";": "Semicolon  ;",
  "\t": "Tab",
  "|": "Pipe  |",
};

export function isDelimiter(value: unknown): value is Delimiter {
  return typeof value === "string" && (DELIMITERS as readonly string[]).includes(value);
}

const BOM = "﻿";

/** Removes a leading byte-order mark. Only ever the first character. */
export function stripBom(input: string): string {
  return input.startsWith(BOM) ? input.slice(BOM.length) : input;
}

/**
 * Guess the delimiter by counting candidates on the header line, outside quoted
 * sections. Most frequent wins; ties fall back to the order in `DELIMITERS`,
 * which puts the comma first.
 */
export function detectDelimiter(input: string): Delimiter {
  const text = stripBom(input);
  const counts = new Map<Delimiter, number>(DELIMITERS.map((d) => [d, 0]));

  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;

    if (char === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i += 1;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;
    if (char === "\n" || char === "\r") break;

    if (isDelimiter(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }

  let best: Delimiter = DEFAULT_DELIMITER;
  let bestCount = 0;
  for (const delimiter of DELIMITERS) {
    const count = counts.get(delimiter) ?? 0;
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

/* -------------------------------------------------------------------------- */
/* The scan                                                                   */
/* -------------------------------------------------------------------------- */

export interface CsvRecord {
  fields: string[];
  /** 1-based line in the source file where this record starts. */
  line: number;
}

function isBlank(fields: readonly string[]): boolean {
  return fields.every((field) => field.trim() === "");
}

/**
 * The single pass over a delimited document.
 *
 * Entirely blank records are dropped — including the one a trailing newline
 * always produces — but they still advance the line counter, so the numbers in
 * the report match what the operator sees in their spreadsheet.
 */
export function readRecords(input: string, delimiter: string = DEFAULT_DELIMITER): CsvRecord[] {
  const text = stripBom(input);
  const records: CsvRecord[] = [];

  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  /** True until the current field has consumed its first character. */
  let atFieldStart = true;
  /** True once the current record has consumed anything at all. */
  let recordOpen = false;
  let line = 1;
  let recordLine = 1;

  const closeRecord = () => {
    fields.push(field);
    if (!isBlank(fields)) records.push({ fields, line: recordLine });
    fields = [];
    field = "";
    atFieldStart = true;
    recordOpen = false;
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;

    if (!recordOpen) {
      recordLine = line;
      recordOpen = true;
    }

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
          continue;
        }
        inQuotes = false;
        continue;
      }
      // A newline inside quotes is part of the value, but the operator's row
      // numbering still counts it.
      if (char === "\n") line += 1;
      field += char;
      continue;
    }

    if (char === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
      continue;
    }

    if (char === delimiter) {
      fields.push(field);
      field = "";
      atFieldStart = true;
      continue;
    }

    if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      closeRecord();
      line += 1;
      continue;
    }

    field += char;
    atFieldStart = false;
  }

  // Flush the tail. An unterminated quoted field is salvaged, not discarded.
  if (recordOpen) closeRecord();

  return records;
}

/** Records as plain arrays, for callers that do not need line numbers. */
export function readRows(input: string, delimiter: string = DEFAULT_DELIMITER): string[][] {
  return readRecords(input, delimiter).map((record) => record.fields);
}

/* -------------------------------------------------------------------------- */
/* Header + rows                                                              */
/* -------------------------------------------------------------------------- */

export interface CsvTable {
  headers: string[];
  /** Data rows, padded to the header width so `row[index]` is always safe. */
  rows: string[][];
  /** Source line of each data row, index-aligned with `rows`. */
  lineNumbers: number[];
}

export const EMPTY_TABLE: CsvTable = { headers: [], rows: [], lineNumbers: [] };

/** Split a document into a trimmed header row and padded data rows. */
export function readTable(input: string, delimiter?: string): CsvTable {
  const records = readRecords(input, delimiter ?? detectDelimiter(input));
  const [header, ...data] = records;
  if (!header) return EMPTY_TABLE;

  const headers = header.fields.map((value) => value.trim());
  const width = headers.length;

  return {
    headers,
    rows: data.map(({ fields }) => {
      const row = fields.slice(0, width);
      while (row.length < width) row.push("");
      return row;
    }),
    lineNumbers: data.map(({ line }) => line),
  };
}

/** Lowercase a header and drop everything that is not a letter or a digit. */
export function normaliseHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]+/g, "");
}
