"use client";

import * as React from "react";

import { Button, TextButton } from "@/components/ui";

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
const DEBOUNCE_MS = 150;

export interface DocumentPreviewProps {
  /** The editor's `payload` JSON — the same string the form submits. */
  payload: string;
  /** Set when an existing draft is being edited, so its own number is shown. */
  documentId?: string;
  title: string;
  /**
   * Whether the sheet is showing. Owned by the editor, not by this component:
   * collapsing has to widen the *form*, and the grid that decides that lives up
   * there. This half only renders the control and the result.
   */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DocumentPreview({
  payload,
  documentId,
  title,
  open,
  onOpenChange,
}: DocumentPreviewProps) {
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

  const html = rendered?.html ?? null;

  return (
    <div className="flex min-w-0 flex-col gap-xs xl:h-full xl:min-h-0">
      {/*
        One toolbar, read left to right: what this is, whether it is current,
        then what you can do to it.

        Previously "Preview", the status, "Expand" and "Hide" sat as four
        siblings of equal weight, so nothing said which was the title, which was
        state, and which were actions. The title now carries the state beside
        it as a single phrase, and the two controls are grouped apart from it
        with the destructive-to-your-layout one last.
      */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-sm gap-y-xxs">
        <div className="flex items-baseline gap-xs">
          <span className="text-caption-strong text-ink">Preview</span>
          {open ? (
            <span aria-live="polite" className="text-caption text-ink-muted-48">
              · {stale ? "Updating…" : "Matches the PDF"}
            </span>
          ) : null}
        </div>

        <div className="flex items-baseline gap-sm">
          {/*
            Full size, not bigger: the dialog lays the page out at its true A4
            width, which is the whole point. Beside the form the sheet is scaled
            to fit a column, and at column widths a 10pt table row is somewhere
            around 5pt on screen — enough to see the shape of the document, not
            enough to proofread it. This is the control for reading it.
          */}
          {open && html ? <ExpandButton html={html} title={title} /> : null}

          <TextButton className="text-caption text-ink-muted-80" onClick={() => onOpenChange(!open)}>
            {open ? "Hide preview" : "Show preview"}
          </TextButton>
        </div>
      </div>

      {open ? <Sheet html={html} title={title} /> : null}
    </div>
  );
}

/**
 * The sheet at full size, in a modal.
 *
 * The iframe inside is mounted only while the dialog is open. A closed
 * `<dialog>` is `display: none`, and an iframe there still parses and lays out
 * its whole document — on every edit that never opens this, that is an entire
 * A4 page rendered for nobody.
 */
function ExpandButton({ html, title }: { html: string; title: string }) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <TextButton
        className="text-caption"
        onClick={() => {
          setOpen(true);
          dialogRef.current?.showModal();
        }}
      >
        Open full size
      </TextButton>

      {/*
        A native `<dialog>` opened with `showModal()`: focus trap, initial
        focus, Escape-to-close and the inert backdrop are all the platform's,
        and none of them are worth re-implementing.
      */}
      <dialog
        ref={dialogRef}
        aria-label={title}
        onClose={() => setOpen(false)}
        className="m-0 h-[100dvh] max-h-[100dvh] w-full max-w-full border-0 bg-canvas p-0 backdrop:bg-ink/40"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-sm border-b border-hairline px-md py-sm">
            <span className="text-caption-strong text-ink">{title}</span>
            <Button variant="secondary" size="compact" onClick={() => dialogRef.current?.close()}>
              Close
            </Button>
          </div>

          {/*
            The A4 page at its own width, centred, with the overflow scrolling
            rather than the sheet shrinking — a multi-page document scrolls
            here exactly as the PDF pages.
          */}
          <div className="min-h-0 flex-1 overflow-auto bg-canvas-parchment p-md">
            <div className="mx-auto w-full max-w-[794px]">
              {open ? <Sheet html={html} title={title} /> : null}
            </div>
          </div>
        </div>
      </dialog>
    </>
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
      const height = frameRef.current?.clientHeight ?? 0;
      // Never past 1.0 — the sheet is the PDF, and rendering it larger than it
      // prints misrepresents the file. Expand is where a wide screen goes for more.
      if (width > 0 && height > 0) {
        setScale(Math.min(width / PAGE_WIDTH_PX, height / PAGE_HEIGHT_PX, 1));
      }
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
      className="relative flex h-[calc(100dvh-9rem)] items-start justify-center overflow-hidden rounded-sm border border-hairline bg-canvas-parchment xl:h-full"
    >
      {html === null ? (
        <p className="p-md text-caption text-ink-muted-48">
          Fill in the lines and the document appears here.
        </p>
      ) : (
        <div
          className="relative shrink-0"
          style={{
            width: PAGE_WIDTH_PX * scale,
            height: PAGE_HEIGHT_PX * scale,
          }}
        >
          <iframe
            title={title}
            srcDoc={html}
            sandbox=""
            className="absolute left-0 top-0 border-0"
            style={{
              width: PAGE_WIDTH_PX,
              height: PAGE_HEIGHT_PX,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
            }}
          />
        </div>
      )}
    </div>
  );
}
