/**
 * Pure string helpers shared between the catalogue's query layer, its Server
 * Actions and — importantly — the invoice line-item editor, which needs
 * `buildLineDescription` to produce the same text for an ad-hoc line that the
 * picker produces for a catalogue one.
 *
 * Deliberately free of `server-only` so both the client editor and the unit
 * tests can import it. `./queries.ts` is server-only and cannot be.
 */

/**
 * The description a picked catalogue entry writes onto its document line.
 *
 * "Name" when there is no description, "Name — description" when there is. The
 * separator is an em dash with spaces, matching how the rest of the product
 * writes a qualified label.
 */
export function buildLineDescription(name: string, description?: string | null): string {
  const trimmedName = name.trim();
  const trimmedDescription = (description ?? "").trim();
  if (trimmedDescription === "") return trimmedName;
  if (trimmedName === "") return trimmedDescription;
  return `${trimmedName} — ${trimmedDescription}`;
}

/**
 * Escapes a user's search term for use inside an `ILIKE` pattern.
 *
 * Without this, searching for "50%" matches every row in the catalogue, "_" is a
 * silent single-character wildcard, and a lone backslash produces a malformed
 * pattern. Postgres's default `ILIKE` escape character is the backslash, so all
 * three of `\`, `%` and `_` get one prefixed — and `\` is handled first by the
 * single pass, so an escape is never itself re-escaped.
 */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/**
 * RFC 4122 shape check.
 *
 * Postgres raises `22P02 invalid input syntax for type uuid` for a malformed id,
 * which would surface as a 500 on a URL a user simply mistyped. Checking the
 * shape first turns that into a clean "not found".
 */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/**
 * Collapses a search box's value to the canonical form the query layer uses:
 * trimmed, inner runs of whitespace squeezed, and capped so a pathological term
 * cannot be posted straight into an `ILIKE`.
 */
export function normaliseSearchTerm(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, maxLength);
}
