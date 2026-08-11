/**
 * What a country implies about currency and locale.
 *
 * Onboarding asked for the business country and then ignored it: the next step
 * offered USD and `en-US` regardless, so a business in the United Kingdom could
 * complete setup denominated in dollars and formatting dates the American way
 * — and those defaults then land on every document it ever raises.
 *
 * A *suggestion*, never a decision. Both fields stay editable, and a country
 * this table has never heard of leaves them at the existing defaults rather
 * than guessing.
 *
 * ponytail: a lookup table of the countries this product plausibly serves, not
 * a full ISO-3166 → ISO-4217 dataset. Matching is deliberately forgiving
 * because the field is free text — "United Kingdom", "united kingdom", "UK" and
 * "GB" all have to work, since that is what people type.
 */

export interface CountryDefaults {
  currency: string;
  locale: string;
}

/**
 * Keyed by normalised name or ISO code. Several keys may point at one entry —
 * that is the point, since the input is prose rather than a code.
 */
const TABLE: Readonly<Record<string, CountryDefaults>> = {
  "united kingdom": { currency: "GBP", locale: "en-GB" },
  uk: { currency: "GBP", locale: "en-GB" },
  gb: { currency: "GBP", locale: "en-GB" },
  "great britain": { currency: "GBP", locale: "en-GB" },
  england: { currency: "GBP", locale: "en-GB" },
  scotland: { currency: "GBP", locale: "en-GB" },
  wales: { currency: "GBP", locale: "en-GB" },
  "northern ireland": { currency: "GBP", locale: "en-GB" },

  "united states": { currency: "USD", locale: "en-US" },
  "united states of america": { currency: "USD", locale: "en-US" },
  usa: { currency: "USD", locale: "en-US" },
  us: { currency: "USD", locale: "en-US" },

  ireland: { currency: "EUR", locale: "en-IE" },
  ie: { currency: "EUR", locale: "en-IE" },
  germany: { currency: "EUR", locale: "de-DE" },
  de: { currency: "EUR", locale: "de-DE" },
  france: { currency: "EUR", locale: "fr-FR" },
  fr: { currency: "EUR", locale: "fr-FR" },
  spain: { currency: "EUR", locale: "es-ES" },
  es: { currency: "EUR", locale: "es-ES" },
  italy: { currency: "EUR", locale: "it-IT" },
  it: { currency: "EUR", locale: "it-IT" },
  netherlands: { currency: "EUR", locale: "nl-NL" },
  nl: { currency: "EUR", locale: "nl-NL" },

  india: { currency: "INR", locale: "en-IN" },
  in: { currency: "INR", locale: "en-IN" },
  canada: { currency: "CAD", locale: "en-CA" },
  ca: { currency: "CAD", locale: "en-CA" },
  australia: { currency: "AUD", locale: "en-AU" },
  au: { currency: "AUD", locale: "en-AU" },
  "new zealand": { currency: "NZD", locale: "en-NZ" },
  nz: { currency: "NZD", locale: "en-NZ" },
  switzerland: { currency: "CHF", locale: "de-CH" },
  ch: { currency: "CHF", locale: "de-CH" },
  japan: { currency: "JPY", locale: "ja-JP" },
  jp: { currency: "JPY", locale: "ja-JP" },
  "south africa": { currency: "ZAR", locale: "en-ZA" },
  za: { currency: "ZAR", locale: "en-ZA" },
};

/** Lower-cased, punctuation-stripped, whitespace-collapsed. "U.K." and "the UK " both land on "uk". */
function normalise(country: string): string {
  return country
    .toLowerCase()
    .replace(/[.,]/g, "")
    .replace(/^the\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The currency and locale to suggest for `country`, or `null` when there is no
 * confident answer.
 *
 * `null` matters: it means "leave what is already there". Guessing at an
 * unrecognised country would be worse than the current behaviour, because a
 * wrong suggestion presented as a default is harder to notice than an obvious
 * one.
 */
export function defaultsForCountry(country: string | null | undefined): CountryDefaults | null {
  if (!country) return null;
  return TABLE[normalise(country)] ?? null;
}
