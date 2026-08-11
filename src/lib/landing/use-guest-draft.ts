"use client";

import * as React from "react";

import {
  GUEST_DRAFT_STORAGE_KEY,
  currentSessionToken,
  isStaleDraft,
  parseGuestDraft,
  type GuestDraft,
} from "./draft";

/**
 * `localStorage` persistence for the guest invoice builder.
 *
 * Three rules drive everything here, and all three exist because `/` is a
 * **public page on a machine that may be shared**:
 *
 *  1. A stored draft is never rehydrated into the fields on its own. It is
 *     offered ("Resume the invoice you started?") and applied only if the
 *     visitor says yes. The previous visitor's client name, address and prices
 *     are not something to quietly hand to the next person at the same desk.
 *  2. A draft `isStaleDraft` reports is not offered at all — it is deleted on
 *     sight, which is the one place this hook removes data without being asked.
 *  3. Nothing is written until that offer has been resolved. Persisting the
 *     fresh empty form on mount would overwrite the very draft we are about to
 *     offer, and the visitor would accept a resume that no longer exists.
 *
 * The second-tab lock is the `storage` event's own semantics used as-is: the
 * browser fires it in every tab **except** the one that wrote, so a tab that
 * hears the event is by definition not the tab in charge. It goes read-only
 * rather than racing the other one — last-write-wins across two tabs on a
 * 20-line invoice loses real work.
 */

/** Long enough that a burst of typing is one write, short enough to survive a tab close. */
const WRITE_DEBOUNCE_MS = 600;

/** The draft minus the two fields this hook owns. */
export type GuestDraftContent = Omit<GuestDraft, "claimId" | "savedAt">;

export interface GuestDraftStore {
  /** `content` with the identity fields stamped on — what the preview and the claim send. */
  draft: GuestDraft;
  /** A resumable draft found on mount, awaiting the visitor's answer. `null` once answered. */
  resumable: GuestDraft | null;
  /** Take the offered draft: its `claimId` becomes ours, so a re-claim cannot double-issue. */
  acceptResume: () => void;
  /** Decline it and delete the key. */
  declineResume: () => void;
  /** Another tab owns the key; this one must not write over it. */
  locked: boolean;
  /** Write now rather than in {@link WRITE_DEBOUNCE_MS} — call before navigating away. */
  flush: () => void;
}

/**
 * Writes the draft with a fresh `savedAt` — the timestamp the stale check reads
 * — and this session's token, which is what lets the dashboard tell an
 * unfinished invoice of *yours* from one the previous person at this machine
 * left behind.
 */
function persist(draft: GuestDraft): void {
  try {
    window.localStorage.setItem(
      GUEST_DRAFT_STORAGE_KEY,
      JSON.stringify({
        ...draft,
        savedAt: Date.now(),
        sessionToken: currentSessionToken() ?? undefined,
      }),
    );
  } catch {
    // Quota, or a private window that refuses storage. The draft still lives in
    // React state for this session, and interrupting someone mid-sentence to
    // say their browser will not remember it helps nobody.
  }
}

/**
 * The stored draft, read through `useSyncExternalStore`.
 *
 * Not a mount effect. `localStorage` cannot be read during the server render,
 * so a lazy `useState` initialiser would make the client's first render
 * disagree with the server's; an effect that calls `setState` would work but is
 * the cascading-render pattern React now warns about. This is the API shaped
 * for exactly this: `getServerSnapshot` answers `null`, and the real value
 * arrives the moment hydration finishes.
 *
 * `subscribe` is deliberately inert. The draft this tab arrived with never
 * changes underneath it — a write from another tab locks this one (see the
 * `storage` listener below) rather than swapping the draft under the visitor's
 * cursor mid-sentence.
 */
function subscribeToNothing(): () => void {
  return () => {};
}

/*
 * Cached against the raw string. `getSnapshot` must return a referentially
 * stable value or React re-renders forever, and a fresh `JSON.parse` hands back
 * a new object on every call.
 */
let snapshotSource: string | null = null;
let snapshotDraft: GuestDraft | null = null;

function storedSnapshot(): GuestDraft | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(GUEST_DRAFT_STORAGE_KEY);
  } catch {
    // Private browsing, or a storage the browser refuses to hand over. Same
    // meaning here as an empty key: there is no draft to resume.
    return null;
  }

  if (raw !== snapshotSource) {
    snapshotSource = raw;
    snapshotDraft = raw === null ? null : parseStored(raw);
  }
  return snapshotDraft;
}

function noStoredSnapshot(): null {
  return null;
}

function parseStored(raw: string): GuestDraft | null {
  try {
    return parseGuestDraft(JSON.parse(raw));
  } catch {
    // Something another script left in the key, or a half-written value.
    return null;
  }
}

function forgetStored(): void {
  try {
    window.localStorage.removeItem(GUEST_DRAFT_STORAGE_KEY);
  } catch {
    // See `persist` — a storage that refuses us is not worth interrupting for.
  }
}

export function useGuestDraft(content: GuestDraftContent): GuestDraftStore {
  /*
   * Both of these run during the server render too and produce a different
   * value there than on the client. That is harmless precisely because neither
   * is ever rendered: `claimId` and `savedAt` only ever travel inside a fetch
   * body and a `localStorage` string, so there is no markup for React to
   * find a mismatch in.
   */
  const [claimId, setClaimId] = React.useState(() => crypto.randomUUID());
  const [openedAt] = React.useState(() => Date.now());

  const stored = React.useSyncExternalStore(subscribeToNothing, storedSnapshot, noStoredSnapshot);

  /** Has the visitor answered the resume offer — by taking it, or declining it? */
  const [answered, setAnswered] = React.useState(false);
  const [locked, setLocked] = React.useState(false);

  /*
   * `stored.claimId !== claimId` is what separates "somebody else's draft" from
   * "the autosave this tab just wrote".
   *
   * `getSnapshot` is re-read on every render, not once on mount, so the moment
   * the debounce below persists for the first time the stored value becomes the
   * draft currently being typed — and without this check the card would pop up
   * offering the visitor their own half-finished work back at them. A draft
   * this session wrote carries this session's `claimId`; a previous visitor's
   * carries theirs. Accepting a resume adopts its id, which is also why the
   * offer correctly stops after it is taken.
   */
  const offerable = stored !== null && stored.claimId !== claimId && !isStaleDraft(stored);
  const resumable = answered || !offerable ? null : stored;

  /*
   * Nothing may be written until the offer is resolved — rule 3 above.
   * A missing or stale draft resolves it immediately; a live one waits for the
   * visitor. `stored` is `null` during the server render and the hydration
   * pass, which reads as "ready", but effects do not run until after hydration
   * and the debounce is re-armed on the next render, so the empty form never
   * reaches storage ahead of the offer.
   */
  const ready = answered || !offerable;

  /*
   * The live object keeps the instant the builder was opened while the stored
   * copy is re-stamped on every write. That asymmetry is deliberate: `draft` is
   * the preview's cache key, and a timestamp that moved on every save would
   * re-render the sheet for an edit that changed nothing on it.
   */
  const draft = React.useMemo<GuestDraft>(
    () => ({ ...content, claimId, savedAt: openedAt }),
    [content, claimId, openedAt],
  );

  /*
   * Rule 2: a stale draft is deleted on sight rather than offered. This is the
   * one place the hook removes data without being asked, and it is a write to
   * an external system with no state of its own to update — which is what an
   * effect is actually for.
   */
  React.useEffect(() => {
    if (stored !== null && isStaleDraft(stored)) forgetStored();
  }, [stored]);

  React.useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== GUEST_DRAFT_STORAGE_KEY) return;
      setLocked(true);
    };

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  React.useEffect(() => {
    if (!ready || locked) return;
    const timer = setTimeout(() => persist(draft), WRITE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [ready, locked, draft]);

  const acceptResume = React.useCallback(() => {
    if (!resumable) return;
    // The stored `claimId` comes with it. A resumed draft is the *same* draft,
    // and `claimGuestDraftAction` keys its idempotency on that id — minting a
    // fresh one here is how one invoice becomes two.
    setClaimId(resumable.claimId);
    setAnswered(true);
  }, [resumable]);

  const declineResume = React.useCallback(() => {
    forgetStored();
    setAnswered(true);
  }, []);

  const flush = React.useCallback(() => {
    if (locked) return;
    persist(draft);
  }, [locked, draft]);

  return { draft, resumable, acceptResume, declineResume, locked, flush };
}
