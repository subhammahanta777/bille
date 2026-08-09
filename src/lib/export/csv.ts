/**
 * RFC 4180 CSV serialisation.
 *
 * Deliberately **pure**: no database, no `server-only`, no Node built-ins. The
 * escaping rules are the part of the export that is easiest to get subtly wrong
 * and hardest to notice — a client called `Smith, Jones & Co.` silently
 * splitting into two columns is a data-loss bug that only shows up in somebody
 * else's spreadsheet — so they live in one small module that a unit test can
 * hammer directly.
 *
 * Two rules beyond RFC 4180:
 *
 *  1. **Formula injection is neutralised.** A field a spreadsheet would treat as
 *     a formula (`=`, `+`, `-`, `@`, tab or CR at the start) is prefixed with an
 *     apostrophe so Excel, Numbers and LibreOffice show the text instead of
 *     executing it. `=cmd|'/c calc'!A1` typed into a client's company name is a
 *     real, catalogued attack against exported data (OWASP "CSV injection"), and
 *     the export is exactly where it lands in a spreadsheet.
 *
 *     A *plain number* is exempt, because `-1250.00` is a refund, not a formula,
 *     and mangling every negative amount to make a spreadsheet safe would break
 *     the reason the export exists. The exemption is deliberately narrow: only
 *     an optionally-negative decimal literal with nothing else in the field.
 *
 *  2. **The line terminator is CRLF**, as the RFC requires, and the file is
 *     prefixed with a UTF-8 BOM. Without the BOM, Excel on Windows reads a
 *     UTF-8 export as Latin-1 and turns every `£` into `Â£`.
 */

/** Everything a cell may be handed. `null`/`undefined` both render as empty. */
export type CsvValue = string | number | boolean | Date | null | undefined;

/** RFC 4180 §2.1: records are terminated by CRLF. */
export const CSV_LINE_TERMINATOR = "\r\n";

/** U+FEFF. Prepended to the file so Excel detects UTF-8. */
export const UTF8_BOM = "﻿";

/** The MIME type served with every CSV export. */
export const CSV_CONTENT_TYPE = "text/csv; charset=utf-8";

/** Characters that force a field to be quoted (RFC 4180 §2.6). */
const MUST_QUOTE = /[",\r\n]/;

/**
 * Leading characters a spreadsheet may interpret as the start of a formula.
 * Tab and CR are included because Excel strips them and then re-reads the
 * first surviving character.
 */
const FORMULA_LEAD = /^[=+\-@\t\r]/;

/** An unambiguous decimal literal: the one thing allowed to start with `-`. */
const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/;

/** The character prefixed to a risky field. */
export const FORMULA_GUARD = "'";

/** Renders any accepted value as its raw (unescaped) text. */
export function csvText(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) return value.toISOString();
  if (!Number.isFinite(value)) {
    throw new TypeError(`Refusing to write a non-finite number (${String(value)}) to CSV.`);
  }
  return String(value);
}

/**
 * True when a spreadsheet would try to evaluate this text.
 * Exported so the test suite can state the rule directly.
 */
export function isFormulaLike(text: string): boolean {
  if (!FORMULA_LEAD.test(text)) return false;
  return !PLAIN_NUMBER.test(text);
}

/** Prefixes a formula-like field with an apostrophe. Idempotent-by-construction. */
export function neutraliseFormula(text: string): string {
  return isFormulaLike(text) ? `${FORMULA_GUARD}${text}` : text;
}

/**
 * One field, escaped and (where required) quoted.
 *
 * Quoting is applied when the field contains a comma, a double quote or a line
 * break; when it has leading or trailing whitespace, which an unquoted field
 * would let a reader trim; and whenever the formula guard was added, so the
 * change is visible rather than lurking.
 */
export function escapeCsvField(value: CsvValue): string {
  const raw = csvText(value);
  const guarded = neutraliseFormula(raw);

  const needsQuotes =
    MUST_QUOTE.test(guarded) || guarded !== guarded.trim() || guarded !== raw;

  if (!needsQuotes) return guarded;
  return `"${guarded.replaceAll('"', '""')}"`;
}

/** One record, terminated by CRLF. */
export function csvRow(values: readonly CsvValue[]): string {
  return `${values.map(escapeCsvField).join(",")}${CSV_LINE_TERMINATOR}`;
}

/** A whole small table, BOM included. For anything large, stream it instead. */
export function csvDocument(
  header: readonly string[],
  rows: Iterable<readonly CsvValue[]>,
): string {
  let out = UTF8_BOM + csvRow(header);
  for (const row of rows) out += csvRow(row);
  return out;
}
