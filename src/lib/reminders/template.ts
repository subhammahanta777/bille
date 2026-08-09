/**
 * Placeholder substitution for `settings.reminderBodyTemplate` (§5 — "message
 * templates already in settings"). Deliberately pure — no database, no
 * `server-only` — so it can be unit-tested without a DB and reused by both the
 * scheduled evaluator and the manual "send now" action.
 *
 * Tokens are `{{name}}`; an unknown token is left verbatim rather than
 * replaced with an empty string, so a typo in a template is visible in the
 * rendered message instead of silently vanishing.
 */

export type TemplateTokens = Record<string, string>;

const TOKEN_PATTERN = /\{\{\s*(\w+)\s*\}\}/g;

export function renderTemplateString(template: string, tokens: TemplateTokens): string {
  return template.replace(TOKEN_PATTERN, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(tokens, key) ? tokens[key]! : match,
  );
}
