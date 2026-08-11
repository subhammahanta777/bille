/**
 * Canonical IANA timezone names.
 *
 * The onboarding wizard reads the browser's zone and shows it back
 * ("Timezone detected as …"). On a great many machines that produces a
 * *deprecated* identifier — `Asia/Calcutta` rather than `Asia/Kolkata` — which
 * looks careless to anyone who knows the difference, and travels into the
 * settings row and every export from there.
 *
 * `Intl` will not fix it. It does not canonicalize legacy names, and on some
 * runtimes it maps them the wrong way:
 *
 *   Intl.DateTimeFormat().resolvedOptions().timeZone      -> "Asia/Calcutta"
 *   ...({ timeZone: "Asia/Calcutta" })                    -> "Asia/Calcutta"
 *   ...({ timeZone: "Asia/Kolkata"  })                    -> "Asia/Calcutta"
 *
 * That last line is the problem in miniature: even asking for the modern name
 * hands back the deprecated one. So the mapping has to be explicit.
 *
 * ponytail: a hand-kept table of the aliases people actually encounter, not the
 * whole tzdata backward file (which is several hundred entries and changes with
 * every release). An unlisted alias passes through unchanged, which is the
 * status quo rather than a regression. If this ever needs to be exhaustive,
 * generate it from tzdata's `backward` file at build time instead of growing
 * this by hand.
 */

/** Deprecated identifier -> the current canonical one. */
export const TIMEZONE_ALIASES: Readonly<Record<string, string>> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Dacca": "Asia/Dhaka",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Ulan_Bator": "Asia/Ulaanbaatar",
  "Europe/Kiev": "Europe/Kyiv",
  "Europe/Uzhgorod": "Europe/Kyiv",
  "Europe/Zaporozhye": "Europe/Kyiv",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Godthab": "America/Nuuk",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};

/** Maps a deprecated zone to its current name. Anything unrecognised is returned as-is. */
export function canonicalTimezone(timezone: string): string {
  return TIMEZONE_ALIASES[timezone] ?? timezone;
}

/**
 * The browser's timezone, canonicalized.
 *
 * Falls back to `Etc/UTC` when the runtime reports nothing — a real possibility
 * in locked-down environments, and better than storing an empty string on the
 * business record.
 */
export function detectTimezone(): string {
  let detected = "";
  try {
    detected = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    // A runtime without a usable ICU build. UTC is the honest answer.
  }
  return canonicalTimezone(detected || "Etc/UTC");
}
