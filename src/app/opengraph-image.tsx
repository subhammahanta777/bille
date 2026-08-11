import { ImageResponse } from "next/og";

/**
 * The social share card for the site root.
 *
 * A Next file-convention image (`next/og`'s `ImageResponse` ships with the
 * framework — no dependency, no external fetch, so it respects the same
 * self-contained rule the rest of the app does). It renders at request time
 * from static markup only: no database, no session, nothing that could fail on
 * the free tier. `metadataBase` in `layout.tsx` turns it into the absolute URL
 * the `og:image` tag needs.
 *
 * Deliberately plain — the wordmark, the one-line pitch, the domain — in the
 * app's own ink-on-canvas palette, so a pasted link looks like the product
 * rather than a stock template.
 */

export const runtime = "edge";
export const alt = "finvoyce — make an invoice, free";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#ffffff",
          padding: "80px",
        }}
      >
        <div style={{ fontSize: 44, fontWeight: 600, color: "#1d1d1f", letterSpacing: "-0.02em" }}>
          finvoyce
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div
            style={{
              fontSize: 96,
              fontWeight: 600,
              color: "#1d1d1f",
              letterSpacing: "-0.03em",
              lineHeight: 1.05,
            }}
          >
            Make an invoice, free.
          </div>
          <div style={{ fontSize: 40, color: "#55555c", lineHeight: 1.3 }}>
            Build it in your browser, download the PDF. No account needed to start.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 32,
            color: "#85858e",
          }}
        >
          <span>finvoyce.com</span>
          <span
            style={{
              background: "#1d1d1f",
              color: "#ffffff",
              padding: "12px 28px",
              borderRadius: "999px",
              fontSize: 28,
            }}
          >
            Free to start
          </span>
        </div>
      </div>
    ),
    { ...size },
  );
}
