"use client";

import * as React from "react";

import { Button, TextButton } from "@/components/ui";
import type { GuestDraft } from "@/lib/landing/draft";

/**
 * The live sheet beside the guest builder.
 *
 * Same argument as `documents/document-preview.tsx`: the sheet is **server
 * HTML in a sandboxed iframe**, not a second React copy of the document, so
 * what a signed-out visitor sees cannot drift from the PDF they download after
 * claiming it. The two components are deliberately not shared — they post to
 * different endpoints and, more to the point, they sit either side of a trust
 * boundary. `/api/landing/preview` is reachable by anyone on the internet and
 * is throttled accordingly; this component is the half that has to explain a
 * 429 to someone who has not signed up yet.
 *
 * `sandbox=""` grants the frame nothing: no scripts, no forms, no same-origin
 * access. The route answers `text/plain` for the same reason — see its own
 * note — and `srcDoc` does not care about the content type.
 */

/** A4 at 96dpi. The sheet is authored in millimetres; this is that page in px. */
const PAGE_WIDTH_PX = 794;
const PAGE_HEIGHT_PX = 1123;

/** Long enough that a burst of typing is one request, short enough to feel live. */
const DEBOUNCE_MS = 400;

/** How long to wait out a 429 before trying again on the visitor's behalf. */
const BUSY_RETRY_MS = 4000;

export interface GuestPreviewProps {
  draft: GuestDraft;
  title: string;
  compact?: boolean;
}

export function GuestPreview({ draft, title, compact = false }: GuestPreviewProps) {
  /*
   * The rendered sheet is stored *with the input it came from*, so "is this out
   * of date?" is a comparison rather than a second piece of state that has to
   * be set in lockstep with the fetch — and never gets out of step with it.
   */
  const [rendered, setRendered] = React.useState<{ payload: string; html: string } | null>(null);
  /** Epoch ms of the last 429, or 0. A fresh instant per refusal re-arms the retry below. */
  const [busyAt, setBusyAt] = React.useState(0);
  const [attempt, setAttempt] = React.useState(0);

  const payload = React.useMemo(() => JSON.stringify({ draft }), [draft]);
  const stale = rendered?.payload !== payload;

  React.useEffect(() => {
    const controller = new AbortController();

    const timer = setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch("/api/landing/preview", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: payload,
            signal: controller.signal,
          });

          // 429 is the one failure a visitor must be told about. It is also the
          // one they are most likely to misread as "my invoice was rejected",
          // so it gets its own state and its own reassuring wording rather than
          // the silence 204 gets.
          if (response.status === 429) {
            setBusyAt(Date.now());
            return;
          }

          setBusyAt(0);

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
    // `attempt` is not read in the body — it is the retry below asking for
    // another run with the same payload, which is the only way to re-fire an
    // effect whose real input has not changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, attempt]);

  /*
   * Retry a throttled preview instead of waiting for the next keystroke: a
   * visitor who has finished typing and is looking at a stale sheet would
   * otherwise have to guess that touching a field fixes it.
   */
  React.useEffect(() => {
    if (busyAt === 0) return;
    const timer = setTimeout(() => setAttempt((count) => count + 1), BUSY_RETRY_MS);
    return () => clearTimeout(timer);
  }, [busyAt]);

  const status = busyAt > 0
    ? "The preview is busy right now — nothing you have typed is lost, and the sheet will catch up in a moment."
    : stale
      ? "Updating…"
      /*
       * Not "matches the PDF you will download" — the authenticated editor can
       * say that and this cannot. That sheet goes through
       * `buildEditorRenderModel`, which reads the account's real settings and
       * branding. This one goes through `buildGuestRenderModel`, which has no
       * account to read: the downloaded file is rendered later from the rows
       * the claim writes, so it also carries the payment instructions, bank
       * details, tax note and signature that come from `settings` — nothing a
       * brand-new account has, but a returning one does. Close enough to
       * promise the design; not close enough to promise the bytes.
       */
      : "This is how your invoice will look.";

  const html = rendered?.html ?? null;

  return (
    <div className="flex min-w-0 flex-col gap-xs xl:sticky xl:top-lg">
      <div className="flex flex-wrap items-baseline justify-between gap-x-sm gap-y-xxs">
        <span className="text-caption-strong text-ink">Preview</span>
        <div className="flex items-baseline gap-sm">
          <span aria-live="polite" className="text-caption text-ink-muted-48">
            {status}
          </span>
          {html ? <ExpandButton html={html} title={title} /> : null}
        </div>
      </div>

      <Sheet html={html} title={title} compact={compact} />
    </div>
  );
}

/**
 * The sheet at true page width, in a full-viewport modal.
 *
 * Beside the form the sheet is scaled to fit its column; this is how someone
 * reads the fine print before they hand over an account for it. The iframe is
 * mounted only while the dialog is open — a closed `<dialog>` is
 * `display: none`, and an iframe there still lays out its whole document, which
 * on every visit that never taps Expand would be an A4 page rendered for nobody.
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
        Expand
      </TextButton>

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
function Sheet({ html, title, compact = false }: { html: string | null; title: string; compact?: boolean }) {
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
      // Never past 1.0: the sheet is the PDF, and rendering it larger than it
      // prints is a quiet lie about the file. A wide column caps at real size;
      // Expand is where you go for more.
      if (width > 0) setScale(Math.min(width / PAGE_WIDTH_PX, 1));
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
    // A scrolling viewport, not a reserved A4 box. `height: PAGE_HEIGHT * scale`
    // stood a full page in the layout however little was on it — the "blank
    // parchment under the invoice". Capping to the viewport and scrolling the
    // overflow means a one-line invoice takes one line's worth of attention and
    // a long one still fits, without measuring a sandboxed frame we cannot read.
    <div
      ref={frameRef}
      className="overflow-auto rounded-sm border border-hairline bg-canvas-parchment"
      style={{
        height: Math.min(PAGE_HEIGHT_PX * scale, PAGE_HEIGHT_PX),
        maxHeight: compact ? "min(680px, 72dvh)" : "calc(100dvh - 9rem)",
      }}
    >
      {html === null ? (
        <p className="p-md text-caption text-ink-muted-48">
          Fill in the lines and the invoice appears here.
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
