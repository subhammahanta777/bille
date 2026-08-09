/**
 * CSV parsing and column mapping for the bulk client import (§4.6 —
 * "importing clients in bulk (for example from CSV)").
 *
 * Written by hand rather than pulled from npm, and kept **pure** so the same
 * code parses the file in the browser to build the mapping preview and re-parses
 * it on the server to do the actual import. The client's parse is a convenience;
 * the server never trusts it and always re-derives the rows itself.
 *
 * The parser follows RFC 4180 with the pragmatic extensions every real export
 * needs:
 *
 *  - fields may be quoted; a quoted field may contain the delimiter, `"` (as the
 *    doubled `""`), and literal newlines;
 *  - a quote that appears *after* text has already started in a field is a
 *    literal character (`5" pipe`), not the start of a quoted section;
 *  - CRLF, LF and lone CR all end a record;
 *  - a UTF-8 BOM is stripped;
 *  - blank lines are skipped, including the one a trailing newline creates.
 */

import {
  CLIENT_FIELD_KEYS,
  CLIENT_FIELD_LABELS,
  clientErrorMessages,
  clientInputSchema,
  type ClientFieldKey,
  type ClientInput,
} from "./schema";

/* -------------------------------------------------------------------------- */
/* Parser                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Ceilings on a single import, so one pasted file cannot stall the server.
 *
 * They live here rather than beside the action because a `"use server"` module
 * may only export async functions — a `const` in `./actions.ts` is a build
 * error, not a lint nit.
 */
export const MAX_IMPORT_BYTES = 2_000_000;
export const MAX_IMPORT_ROWS = 5_000;

/**
 * Size of `value` as UTF-8 **bytes**, which is the unit `MAX_IMPORT_BYTES` is
 * expressed in.
 *
 * `String.length` — and therefore zod's `.max()` on a string — counts UTF-16
 * code units, not bytes. A directory of accented European or CJK company names
 * is two to three bytes per character, so a length check would let roughly
 * three times the intended payload through. Measure the bytes instead.
 */
export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** Does this CSV payload fit inside the single-import ceiling? */
export function isWithinImportByteLimit(value: string): boolean {
  // Cheap rejection first: one UTF-16 code unit is never fewer than one UTF-8
  // byte, so anything past the ceiling in code units is past it in bytes too,
  // and a 40 MB paste never gets encoded just to be refused.
  if (value.length > MAX_IMPORT_BYTES) return false;
  return utf8ByteLength(value) <= MAX_IMPORT_BYTES;
}

/** Delimiters we know how to recognise, most likely first. */
export const CSV_DELIMITERS = [",", ";", "\t", "|"] as const;
export type CsvDelimiter = (typeof CSV_DELIMITERS)[number];

export const DEFAULT_DELIMITER: CsvDelimiter = ",";

function stripBom(input: string): string {
  return input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
}

/** Is this record entirely empty (a blank line, or a line of nothing but spaces)? */
function isBlankRecord(record: readonly string[]): boolean {
  return record.every((field) => field.trim() === "");
}

export interface CsvRecord {
  fields: string[];
  /** 1-based source line the record starts on. */
  line: number;
}

/**
 * The one and only scan of a CSV document.
 *
 * Records carry the line they started on so the import report can point the
 * operator at a row in their spreadsheet. Deriving that in a second pass would
 * mean two state machines that have to agree about blank lines and multi-line
 * quoted fields; there is only ever one here.
 *
 * Ragged rows are returned exactly as written — padding is `parseCsvTable`'s
 * job, so a caller can still tell "the cell was empty" from "the row was short".
 */
export function parseCsvRecords(
  input: string,
  delimiter: string = DEFAULT_DELIMITER,
): CsvRecord[] {
  const text = stripBom(input);
  const records: CsvRecord[] = [];

  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  /** True until the first character of the current field is consumed. */
  let atFieldStart = true;
  let line = 1;
  let recordLine = 1;
  /** False until the current record has consumed at least one character. */
  let recordOpen = false;

  const endRecord = () => {
    fields.push(field);
    if (!isBlankRecord(fields)) records.push({ fields, line: recordLine });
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
          // "" inside a quoted field is a literal quote.
          field += '"';
          i += 1;
          continue;
        }
        inQuotes = false;
        continue;
      }
      // A newline inside quotes belongs to the value, but still advances the
      // line counter — the operator's spreadsheet row numbering is what matters.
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
      endRecord();
      line += 1;
      continue;
    }

    field += char;
    atFieldStart = false;
  }

  // Flush whatever the last line left behind. An unterminated quoted field is
  // salvaged rather than thrown away — a truncated export should still import
  // every row that did arrive.
  if (recordOpen) endRecord();

  return records;
}

/** Records as plain arrays, for callers that do not care about line numbers. */
export function parseCsv(input: string, delimiter: string = DEFAULT_DELIMITER): string[][] {
  return parseCsvRecords(input, delimiter).map((record) => record.fields);
}

/**
 * Guess the delimiter by counting candidates outside quoted sections on the
 * header line. The winner is the one that appears most often; ties fall back to
 * the order in `CSV_DELIMITERS`, which puts the comma first.
 */
export function detectDelimiter(input: string): CsvDelimiter {
  const text = stripBom(input);
  const counts = new Map<CsvDelimiter, number>(CSV_DELIMITERS.map((d) => [d, 0]));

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

    const candidate = CSV_DELIMITERS.find((d) => d === char);
    if (candidate) counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
  }

  let best: CsvDelimiter = DEFAULT_DELIMITER;
  let bestCount = 0;
  for (const delimiter of CSV_DELIMITERS) {
    const count = counts.get(delimiter) ?? 0;
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }

  return best;
}

export interface CsvTable {
  headers: string[];
  /** Data rows, padded to the header width so `row[index]` is always safe. */
  rows: string[][];
  /**
   * File line number of each data row, so the import report can point at the
   * row the operator sees in their spreadsheet. Blank lines are skipped but
   * still counted.
   */
  lineNumbers: number[];
}

export const EMPTY_CSV_TABLE: CsvTable = { headers: [], rows: [], lineNumbers: [] };

/** Split a document into a header row and data rows padded to the header width. */
export function parseCsvTable(input: string, delimiter?: string): CsvTable {
  const records = parseCsvRecords(input, delimiter ?? detectDelimiter(input));

  const [headerRecord, ...dataRecords] = records;
  if (!headerRecord) return EMPTY_CSV_TABLE;

  const headers = headerRecord.fields.map((header) => header.trim());
  const width = headers.length;

  return {
    headers,
    rows: dataRecords.map(({ fields }) => {
      const row = fields.slice(0, width);
      while (row.length < width) row.push("");
      return row;
    }),
    lineNumbers: dataRecords.map(({ line }) => line),
  };
}

/* -------------------------------------------------------------------------- */
/* Column mapping                                                             */
/* -------------------------------------------------------------------------- */

/** Which CSV column (by index) feeds each client field. */
export type ColumnMapping = Partial<Record<ClientFieldKey, number>>;

export interface ImportFieldSpec {
  key: ClientFieldKey;
  label: string;
  required: boolean;
  /** Header spellings that auto-map to this field, already normalised. */
  aliases: readonly string[];
}

/** Lowercase and drop everything that is not a letter or digit. */
export function normaliseHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

const ALIASES: Record<ClientFieldKey, readonly string[]> = {
  companyName: [
    "company",
    "companyname",
    "client",
    "clientname",
    "name",
    "business",
    "businessname",
    "customer",
  ],
  contactPerson: ["contact", "contactperson", "contactname", "person", "attention", "attn"],
  email: ["email", "emailaddress", "mail", "contactemail"],
  phone: ["phone", "phonenumber", "telephone", "tel", "mobile", "contactphone"],
  website: ["website", "web", "url", "homepage"],
  billingAddressLine1: ["address", "address1", "addressline1", "street", "billingaddress", "line1"],
  billingAddressLine2: ["address2", "addressline2", "line2", "street2"],
  billingCity: ["city", "town", "billingcity"],
  billingRegion: ["region", "county", "state", "province", "billingstate"],
  billingPostalCode: ["postcode", "postalcode", "zip", "zipcode", "billingpostcode"],
  billingCountry: ["country", "countrycode", "billingcountry"],
  taxNumber: ["vat", "vatnumber", "taxnumber", "taxid", "vatid", "tin"],
  registrationNumber: ["registrationnumber", "companynumber", "regno", "companyregistration"],
  currency: ["currency", "currencycode", "defaultcurrency"],
  defaultPaymentTermsDays: ["paymentterms", "terms", "duedays", "paymenttermsdays", "netdays"],
  notes: ["notes", "note", "comment", "comments", "description"],
};

const REQUIRED_FIELDS: readonly ClientFieldKey[] = ["companyName"];

export const IMPORT_FIELDS: readonly ImportFieldSpec[] = CLIENT_FIELD_KEYS.map((key) => ({
  key,
  label: CLIENT_FIELD_LABELS[key],
  required: REQUIRED_FIELDS.includes(key),
  aliases: ALIASES[key],
}));

/**
 * Best-effort automatic mapping from header names.
 *
 * An exact normalised match wins over an alias match, and a column is never
 * assigned to two fields — otherwise a file with both "Company" and "Company
 * number" would map both to `companyName`.
 */
export function guessColumnMapping(headers: readonly string[]): ColumnMapping {
  const normalised = headers.map(normaliseHeader);
  const mapping: ColumnMapping = {};
  const taken = new Set<number>();

  const claim = (key: ClientFieldKey, index: number) => {
    mapping[key] = index;
    taken.add(index);
  };

  // Pass 1: the header is exactly the field key or its primary alias.
  for (const field of IMPORT_FIELDS) {
    const exact = normalised.findIndex(
      (header, index) =>
        !taken.has(index) && header !== "" && header === normaliseHeader(field.key),
    );
    if (exact >= 0) claim(field.key, exact);
  }

  // Pass 2: any remaining alias.
  for (const field of IMPORT_FIELDS) {
    if (mapping[field.key] !== undefined) continue;
    const index = normalised.findIndex(
      (header, position) => !taken.has(position) && header !== "" && field.aliases.includes(header),
    );
    if (index >= 0) claim(field.key, index);
  }

  return mapping;
}

/** Fields that must be mapped before an import can run. */
export function missingRequiredFields(mapping: ColumnMapping): ClientFieldKey[] {
  return REQUIRED_FIELDS.filter((key) => mapping[key] === undefined);
}

/* -------------------------------------------------------------------------- */
/* Row building and validation                                                */
/* -------------------------------------------------------------------------- */

export type ImportRowStatus = "valid" | "invalid";

export interface ImportRow {
  /** Position among the data rows, 1-based — what the preview numbers. */
  index: number;
  /** Line in the source file, so it can be found in a spreadsheet. */
  lineNumber: number;
  status: ImportRowStatus;
  /** The mapped raw cell values, for showing the row back to the operator. */
  values: Partial<Record<ClientFieldKey, string>>;
  /** Set when `status` is "valid". */
  data?: ClientInput;
  /** One entry per problem, already phrased for display. */
  errors: string[];
}

/** Pulls the mapped cells out of one CSV row. */
function rowValues(row: readonly string[], mapping: ColumnMapping) {
  const values: Partial<Record<ClientFieldKey, string>> = {};
  for (const key of CLIENT_FIELD_KEYS) {
    const index = mapping[key];
    if (index === undefined) continue;
    const cell = row[index];
    if (cell === undefined) continue;
    const trimmed = cell.trim();
    if (trimmed !== "") values[key] = trimmed;
  }
  return values;
}

/**
 * Validate every data row against `clientInputSchema` and flag duplicates
 * *within the file* — importing the same address twice is almost always a
 * spreadsheet mistake, and it is much cheaper to catch here than to unpick
 * afterwards.
 */
export function buildImportRows(table: CsvTable, mapping: ColumnMapping): ImportRow[] {
  const missing = missingRequiredFields(mapping);
  const seenEmails = new Map<string, number>();

  return table.rows.map((row, position) => {
    const index = position + 1;
    const lineNumber = table.lineNumbers[position] ?? index + 1;
    const values = rowValues(row, mapping);

    if (missing.length > 0) {
      return {
        index,
        lineNumber,
        status: "invalid" as const,
        values,
        errors: missing.map((key) => `${CLIENT_FIELD_LABELS[key]} is not mapped to a column.`),
      };
    }

    const parsed = clientInputSchema.safeParse(values);
    if (!parsed.success) {
      return {
        index,
        lineNumber,
        status: "invalid" as const,
        values,
        errors: clientErrorMessages(parsed.error),
      };
    }

    const email = parsed.data.email?.toLowerCase();
    if (email) {
      const firstSeen = seenEmails.get(email);
      if (firstSeen !== undefined) {
        return {
          index,
          lineNumber,
          status: "invalid" as const,
          values,
          errors: [`Duplicate email in this file — already used by row ${firstSeen}.`],
        };
      }
      seenEmails.set(email, index);
    }

    return {
      index,
      lineNumber,
      status: "valid" as const,
      values,
      data: parsed.data,
      errors: [],
    };
  });
}

export interface ImportRowSummary {
  total: number;
  valid: number;
  invalid: number;
}

export function summariseImportRows(rows: readonly ImportRow[]): ImportRowSummary {
  const valid = rows.filter((row) => row.status === "valid").length;
  return { total: rows.length, valid, invalid: rows.length - valid };
}
