"use client";

import * as React from "react";

/**
 * The live sheet beside the editor.
 *
 * It renders **server HTML in a sandboxed iframe**, not a second React copy of
 * the document. `POST /api/documents/preview` answers with the exact markup
 * `renderDocumentHtml` produces for `/pay/[token]` and `renderDocumentPdf`
 * prints (§5.1.3), so what is on screen while typing cannot drift from what
 * the client will receive. A React re-implementation here would be that second
 * implementation, and it would drift the first time a theme gained a field.
 *
 * `sandbox=""` grants the frame nothing at all — no scripts, no forms, no
 * same-origin access. The markup is our own and carries no script, but the
 * document data inside it is user-entered, so the frame is treated as
 * untrusted regardless.
 */

/** A4 at 96dpi. The sheet is authored in millimetres; this is that page in px. */
const PAGE_WIDTH_PX = 794;
const PAGE_HEIGHT_PX = 1123;

/** Long enough that a burst of typing is one request, short enough to feel live. */
const DEBOUNCE_MS = 400;

export interface DocumentPreviewProps {
  /** The editor's `payload` JSON — the same string the form submits. */
  payload: string;
  /** Set when an existing draft is being edited, so its own number is shown. */
  documentId?: string;
  title: string;
}

export function DocumentPreview({ payload, documentId, title }: DocumentPreviewProps) {
  /*
   * The rendered sheet is stored *with the input it came from*, so "is this
   * out of date?" is a comparison rather than a second piece of state that has
   * to be set in lockstep with the fetch — and never gets out of step with it.
   */
  const [rendered, setRendered] = React.useState<{ payload: string; html: string } | null>(null);
  const stale = rendered?.payload !== payload;

  React.useEffect(() => {
    const controller = new AbortController();

    const timer = setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch("/api/documents/preview", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ documentId: documentId ?? null, payload: JSON.parse(payload) }),
            signal: controller.signal,
          });

          // 204 means "that input does not render yet" — mid-word, or a figure
          // the money engine cannot parse. Keep the last good sheet up and stay
          // marked stale, because it genuinely no longer matches the form.
          if (response.status === 204 || !response.ok) return;

          setRendered({ payload, html: await response.text() });
        } catch {
          // Aborted by the next keystroke, or the network is down. Either way
          // the sheet on screen is the last one that rendered — say so.
        }
      })();
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [payload, documentId]);

  return (
    <div className="flex flex-col gap-xs xl:sticky xl:top-lg">
      <div className="flex items-baseline justify-between gap-sm">
        <span className="text-caption-strong text-ink">Preview</span>
        <span aria-live="polite" className="text-caption text-ink-muted-48">
          {stale ? "Updating…" : "Matches the PDF"}
        </span>
      </div>

      <Sheet html={rendered?.html ?? null} title={title} />
    </div>
  );
}

/**
 * The page, scaled to whatever width the column happens to be.
 *
 * The iframe is laid out at its true A4 pixel size and then transformed down,
 * rather than given a percentage width: a narrow iframe would trip the
 * stylesheet's own small-screen rules and show the *mobile* rendering of the
 * document, which is not what the client is going to be sent.
 */
function Sheet({ html, title }: { html: string | null; title: string }) {
  const frameRef = React.useRef<HTMLDivElement>(null);
  const [scale, setScale] = React.useState(1);

  /*
   * Three ways in, one measurement. A `ResizeObserver` alone is not enough:
   * its callbacks are only delivered while the page is actually rendering, so
   * a backgrounded tab keeps whatever scale it was first given and the sheet
   * spills past its frame. The mount measurement covers that first paint, and
   * `resize` covers a viewport change the observer slept through. They all set
   * the same value, so the extra calls cost a no-op render at worst.
   */
  React.useEffect(() => {
    const measure = () => {
      const width = frameRef.current?.clientWidth ?? 0;
      if (width > 0) setScale(width / PAGE_WIDTH_PX);
    };

    measure();

    const observer = new ResizeObserver(measure);
    if (frameRef.current) observer.observe(frameRef.current);
    window.addEventListener("resize", measure);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  return (
    <div
      ref={frameRef}
      className="overflow-hidden rounded-sm border border-hairline bg-canvas-parchment"
      style={{ height: PAGE_HEIGHT_PX * scale }}
    >
      {html === null ? (
        <p className="p-md text-caption text-ink-muted-48">
          Fill in the lines and the document appears here.
        </p>
      ) : (
        <iframe
          title={title}
          srcDoc={html}
          sandbox=""
          style={{
            width: PAGE_WIDTH_PX,
            height: PAGE_HEIGHT_PX,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            border: 0,
          }}
        />
      )}
    </div>
  );
}
