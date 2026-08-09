/**
 * A readable device label for the owner's session list.
 *
 * Deliberately crude, and deliberately dependency-free so it can run in a
 * client component or a test: a full user-agent database is not worth shipping
 * for one line of text in a settings table, and the raw string stays on the
 * `sessions` row for anyone who needs the detail.
 *
 * Order matters. Edge and Opera both claim to be Chrome, and Chrome claims to
 * be Safari, so the most specific token has to be tested first.
 */
export function describeUserAgent(userAgent: string | null | undefined): string {
  if (!userAgent) return "Unknown device";

  const browser = /\bEdgA?\//.test(userAgent)
    ? "Edge"
    : /\bOPR\/|\bOpera\b/.test(userAgent)
      ? "Opera"
      : /\bFirefox\/|\bFxiOS\//.test(userAgent)
        ? "Firefox"
        : /\bCriOS\/|\bChrome\//.test(userAgent)
          ? "Chrome"
          : /\bSafari\//.test(userAgent)
            ? "Safari"
            : "Browser";

  const platform = /\biPhone\b/.test(userAgent)
    ? "iPhone"
    : /\biPad\b/.test(userAgent)
      ? "iPad"
      : /\bAndroid\b/.test(userAgent)
        ? "Android"
        : /\bMac OS X\b|\bMacintosh\b/.test(userAgent)
          ? "macOS"
          : /\bWindows\b/.test(userAgent)
            ? "Windows"
            : /\bLinux\b|\bX11\b/.test(userAgent)
              ? "Linux"
              : "an unknown platform";

  return `${browser} on ${platform}`;
}
