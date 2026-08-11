"use client";

import * as React from "react";

import { Button, ButtonLink, Card, TextButton, TextLink, buttonClasses } from "@/components/ui";
import { claimGuestDraftAction, type ClaimResult } from "@/lib/landing/claim";
import {
  GUEST_DRAFT_STORAGE_KEY,
  isStaleDraft,
  parseGuestDraft,
  type GuestDraft,
} from "@/lib/landing/draft";

/**
 * The claim itself: the draft in `localStorage` becomes rows, and the visitor
 * gets the file they came for.
 *
 * Four things here are load-bearing and none of them are obvious:
 *
 *  1. **The claim fires exactly once.** React's strict mode runs effects twice
 *     in development, and a second call here is a second invoice on somebody's
 *     numbering sequence. `claimGuestDraftAction` is idempotent on `claimId` as
 *     well, but a defence that only exists on one side of a network call is a
 *     defence that stops existing the moment either side is refactored.
 *  2. **The PDF is fetched before anything claims it was downloaded.** The
 *     route answers `502` with a `text/plain` body when Puppeteer falls over,
 *     and a cold Chromium on a spun-down instance takes seconds to answer at
 *     all. Firing a download and declaring victory in the same tick "downloads"
 *     the error text and lies about it.
 *  3. **The programmatic click is best effort.** By the time the blob arrives,
 *     the user activation from the signup submit is long spent — Safari drops
 *     the synthetic click silently and says nothing. So the confirmation never
 *     asserts that a file arrived; it says what it can observe and puts a real
 *     `<a download>` in front of the user, which is a genuine click and always
 *     works.
 *  4. **The draft is cleared only after a successful claim.** On every failure
 *     path the draft *is* the retry, and it is the only copy in existence.
 */

/** The success half of the action's result, which most of this file works with. */
type ClaimOk = Extract<ClaimResult, { status: "ok" }>;

interface Download {
  /** An object URL over the fetched blob. Revoked when it is replaced or unmounted. */
  url: string;
  filename: string;
}

type State =
  | { phase: "reading" }
  | { phase: "empty" }
  | { phase: "claiming" }
  | { phase: "failed"; message: string }
  | { phase: "downloading"; claim: ClaimOk }
  /** `download: null` means the invoice exists but the PDF did not come through. */
  | { phase: "ready"; claim: ClaimOk; download: Download | null };

const PROGRESS: Record<"reading" | "claiming" | "downloading", string> = {
  reading: "Looking for your invoice…",
  claiming: "Creating your invoice…",
  downloading: "Preparing your PDF…",
};

/**
 * Only for a claim that never reached the server. Everything the action itself
 * refuses arrives with its own message, written for the specific reason.
 */
const UNREACHABLE =
  "We could not reach the server to save that invoice. Nothing was written — your draft is still here, so try again.";

export function ClaimRunner({ verified }: { verified: boolean }) {
  const [state, setState] = React.useState<State>({ phase: "reading" });

  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const started = React.useRef(false);
  const objectUrl = React.useRef<string | null>(null);

  /*
   * Where the confirmation's secondary action goes. `/dashboard` is behind the
   * `(app)` verification gate, so an unconfirmed account — every fresh password
   * signup, which is most of the traffic through here — is sent to the step
   * that will actually let them in rather than to a redirect. The page resolves
   * this server-side; see `page.tsx`.
   */
  const next = verified
    ? { href: "/dashboard", label: "Go to your dashboard" }
    : { href: "/verify-email", label: "Confirm your email to open your account" };

  /** Takes ownership of a new object URL, revoking whatever it displaces. */
  const hold = React.useCallback((download: Download | null): Download | null => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = download?.url ?? null;
    return download;
  }, []);

  // The blob stays alive for as long as the Download button is on screen, so
  // the revoke belongs at unmount rather than after the click.
  React.useEffect(
    () => () => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    [],
  );

  const deliver = React.useCallback(
    async (claim: ClaimOk) => {
      setState({ phase: "downloading", claim });
      const download = hold(await fetchPdf(claim));
      if (download) clickDownload(download);
      setState({ phase: "ready", claim, download });
    },
    [hold],
  );

  const run = React.useCallback(async () => {
    const draft = readDraft();
    if (!draft) {
      setState({ phase: "empty" });
      return;
    }

    setState({ phase: "claiming" });

    let result: ClaimResult;
    try {
      result = await claimGuestDraftAction(draft);
    } catch (error) {
      // A dropped connection or a cold start that timed out. The action either
      // committed its whole transaction or none of it, and we cannot tell
      // which from here — but retrying is safe either way, because the claim
      // keys on the draft's own `claimId` and replays rather than re-issues.
      console.error("The claim action did not answer", error);
      setState({ phase: "failed", message: UNREACHABLE });
      return;
    }

    if (result.status === "error") {
      setState({ phase: "failed", message: result.message });
      return;
    }

    // Only now. Before this line the browser holds the only copy of the draft,
    // and every failure above is one the visitor can retry from it.
    forgetDraft();

    await deliver(result);
  }, [deliver]);

  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
  }, [run]);

  /*
   * The dialog is the confirmation, so it opens only once there is something to
   * confirm — after the fetch has succeeded or failed, never while the claim is
   * still in flight. `showModal()` throws on an already-open dialog, which the
   * PDF retry (ready → downloading → ready) would otherwise walk straight into.
   */
  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (state.phase === "ready" && dialog && !dialog.open) dialog.showModal();
  }, [state.phase]);

  const claim = state.phase === "ready" || state.phase === "downloading" ? state.claim : null;

  return (
    <>
      {state.phase === "reading" || state.phase === "claiming" || state.phase === "downloading" ? (
        <Card padding="lg" className="text-center">
          <h1 className="font-display text-body-strong text-ink">Just a moment.</h1>
          <p aria-live="polite" className="mt-xs text-body text-ink-muted-80">
            {PROGRESS[state.phase]}
          </p>
          <p className="mx-auto mt-lg max-w-[46ch] text-caption text-ink-muted-48">
            Don&apos;t close this tab — the invoice is being numbered from your own sequence and
            the PDF is being rendered from it.
          </p>
        </Card>
      ) : null}

      {state.phase === "empty" ? (
        <Card padding="lg" className="text-center">
          <h1 className="font-display text-body-strong text-ink">Nothing to finish here.</h1>
          <p className="mx-auto mt-xs max-w-[48ch] text-body text-ink-muted-80">
            This page finishes an invoice started on the front page, and there isn&apos;t one waiting
            in this browser — which is what you&apos;d expect if you opened the link directly, or
            already claimed it.
          </p>
          <p className="mx-auto mt-sm max-w-[48ch] text-caption text-ink-muted-48">
            Started one in a different window or a private tab? An invoice is saved in the browser
            where you built it — open Finvoyce there and press Download again to finish it.
          </p>
          <ButtonLink href={next.href} className="mt-lg">
            {next.label}
          </ButtonLink>
          {/* A first-time visitor has nothing on the dashboard yet; give them the
              other way out — back to the builder to start one from scratch. */}
          <p className="mt-sm text-caption">
            <TextLink href="/">Start a fresh invoice</TextLink>
          </p>
        </Card>
      ) : null}

      {state.phase === "failed" ? (
        <Card padding="lg">
          <h1 className="font-display text-body-strong text-ink">That invoice was not saved.</h1>
          <p role="alert" className="mt-xs text-body text-ink-muted-80">
            {state.message}
          </p>
          <p className="mt-sm text-caption text-ink-muted-48">
            Your draft is untouched. Trying again claims the same invoice rather than a second one.
          </p>
          <div className="mt-lg flex flex-wrap items-center gap-lg">
            <Button onClick={() => void run()}>Try again</Button>
            <TextLink href={next.href}>{next.label}</TextLink>
          </div>
        </Card>
      ) : null}

      {state.phase === "ready" ? (
        <Card padding="lg" className="text-center">
          <h1 className="font-display text-body-strong text-ink">Your invoice is ready.</h1>
          <p className="mx-auto mt-xs max-w-[46ch] text-body text-ink-muted-80">
            {summarise(state.claim)}
          </p>
          <p className="mt-lg text-caption text-ink-muted-48">
            <TextButton className="text-caption" onClick={() => dialogRef.current?.showModal()}>
              Show the download again
            </TextButton>
          </p>
        </Card>
      ) : null}

      {/*
        `showModal()` brings the focus trap, the initial focus, Escape-to-close
        and the inert backdrop with it — the same argument `auth-gate.tsx` makes
        for using the platform dialog rather than re-implementing one. Closing it
        is not a dead end: the card behind offers it again.
      */}
      <dialog
        ref={dialogRef}
        aria-labelledby="claim-dialog-title"
        className="m-auto w-full max-w-[420px] rounded-lg border-0 bg-canvas p-0 backdrop:bg-ink/40"
      >
        {claim ? (
          <div className="p-lg">
            <div className="flex items-start justify-between gap-md">
              <h2 id="claim-dialog-title" className="font-display text-body-strong text-ink">
                Your invoice is ready.
              </h2>
              {/* Escape already closes it; this is the visible half of that. */}
              <TextButton className="text-caption" onClick={() => dialogRef.current?.close()}>
                Close
              </TextButton>
            </div>
            <p className="mt-xxs text-caption text-ink-muted-80">{summarise(claim)}</p>

            {state.phase === "downloading" ? (
              <p aria-live="polite" className="mt-md text-caption text-ink-muted-80">
                Fetching the PDF…
              </p>
            ) : null}

            {state.phase === "ready" && state.download ? (
              /*
               * Deliberately not "your invoice has downloaded". The synthetic
               * click above is best effort — Safari drops it once the user
               * activation from the auth submit has expired, and there is no
               * event to tell us either way.
               */
              <p className="mt-md text-caption text-ink-muted-80">
                If the download didn&apos;t start, use the button below.
              </p>
            ) : null}

            {state.phase === "ready" && !state.download ? (
              <p role="alert" className="mt-md text-caption text-ink-muted-80">
                The invoice is saved and numbered, but the PDF didn&apos;t come through. That is the
                renderer, not your invoice — try again, or download it any time from the invoice
                itself.
              </p>
            ) : null}

            {claim.logoWarning ? (
              <p className="mt-md rounded-sm border border-hairline bg-canvas-parchment px-sm py-xs text-caption text-ink-muted-80">
                {claim.logoWarning}
              </p>
            ) : null}

            <div className="mt-lg flex flex-col gap-sm">
              {state.phase === "ready" && state.download ? (
                /*
                 * A plain anchor, not `ButtonLink`: `next/link` would treat a
                 * `blob:` URL as a route to prefetch and navigate. This is a
                 * file, and the `download` attribute is what makes it one.
                 */
                <a
                  href={state.download.url}
                  download={state.download.filename}
                  className={buttonClasses({ fullWidth: true })}
                >
                  Download the PDF
                </a>
              ) : (
                <Button
                  fullWidth
                  disabled={state.phase === "downloading"}
                  onClick={() => void deliver(claim)}
                >
                  {state.phase === "downloading" ? "Trying again…" : "Try the download again"}
                </Button>
              )}

              <ButtonLink variant="secondary" fullWidth href={next.href}>
                {next.label}
              </ButtonLink>
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function summarise(claim: ClaimOk): string {
  return claim.number
    ? `Saved as ${claim.number}, for ${claim.clientName}.`
    : `Saved for ${claim.clientName}.`;
}

/**
 * The draft, or null for every reason there might not be one.
 *
 * A stale draft is treated as no draft and deleted, mirroring `useGuestDraft`'s
 * own rule: a public landing page runs on shared machines, and yesterday's
 * visitor's client list is not something to file into today's visitor's
 * account. (This repeats that hook's module-private `readStored` — six lines
 * against exporting a helper from a file this one does not own.)
 */
function readDraft(): GuestDraft | null {
  try {
    const raw = window.localStorage.getItem(GUEST_DRAFT_STORAGE_KEY);
    const draft = raw ? parseGuestDraft(JSON.parse(raw)) : null;
    if (draft && isStaleDraft(draft)) {
      forgetDraft();
      return null;
    }
    return draft;
  } catch {
    // Private browsing, a full quota, or something another script left in the
    // key. All of them mean the same thing here: there is nothing to claim.
    return null;
  }
}

function forgetDraft(): void {
  try {
    window.localStorage.removeItem(GUEST_DRAFT_STORAGE_KEY);
  } catch {
    // A storage that refuses to be written to has nothing in it to remove.
  }
}

/**
 * Fetch the rendered PDF and keep it as a blob rather than navigating to the
 * route. Navigating would work, but it also throws away the one thing this page
 * needs: a way to tell "here is a PDF" from "here is a 502 with the words *The
 * PDF could not be generated* in it", which a browser will happily present as
 * a successful download.
 */
async function fetchPdf(claim: ClaimOk): Promise<Download | null> {
  try {
    const response = await fetch(`/api/documents/${claim.documentId}/pdf`);
    if (!response.ok) {
      console.error("The PDF route refused", { status: response.status });
      return null;
    }
    return {
      url: URL.createObjectURL(await response.blob()),
      /*
       * A blob URL carries no filename, so the `download` attribute has to
       * supply one. It is read back off the route's own `content-disposition`
       * rather than rebuilt here: `documentFilename` would give the identical
       * string, but importing it pulls `@/lib/money` — and therefore decimal.js
       * — into this page's client bundle to name a file.
       */
      filename: filenameFrom(response.headers.get("content-disposition")),
    };
  } catch (error) {
    console.error("The PDF could not be fetched", error);
    return null;
  }
}

/**
 * `attachment; filename="Invoice-INV-26-001.pdf"` → `Invoice-INV-26-001.pdf`.
 *
 * `documentFilename` has already stripped everything outside `[\w.-]` on the
 * way out, so the quoted form is the only one this route can produce and a
 * value that does not match it is not worth guessing at.
 */
function filenameFrom(header: string | null): string {
  return /filename="([\w.-]+)"/.exec(header ?? "")?.[1] ?? "invoice.pdf";
}

/** Best effort, and never reported as success — see the module comment. */
function clickDownload({ url, filename }: Download): void {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  // Firefox only dispatches the download for an anchor that is in the document.
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}
