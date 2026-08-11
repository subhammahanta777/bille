"use client";

import * as React from "react";
import Link from "next/link";

import {
  GUEST_DRAFT_STORAGE_KEY,
  isOwnSessionDraft,
  isStaleDraft,
  parseGuestDraft,
} from "@/lib/landing/draft";

/**
 * The route back to an invoice someone built but never claimed.
 *
 * The guest draft lives in `localStorage`, so it survives a closed tab, a
 * bailed-out signup, a claim that errored — but only in the browser that built
 * it. This banner is how that same browser finds its way back: signed in on the
 * dashboard, it offers to finish the draft still sitting in storage. (The
 * cross-browser case — built in normal Chrome, signed in from incognito — genuinely
 * cannot be recovered without parking the draft server-side keyed on an email
 * anyone could claim, which was rejected as a spoofing hole. The claim page's
 * own copy explains that one.)
 *
 * Reads `localStorage` through `useSyncExternalStore` rather than a mount effect
 * so there is no server/client mismatch and no cascading setState: the server
 * snapshot is `null`, the real draft arrives at hydration, and discarding it
 * dispatches an event that re-reads to `null` and hides the banner.
 */

const DISCARD_EVENT = "bille:guest-draft-discarded";

let cachedRaw: string | null = null;
let cachedDraftName: string | null = null;
let cachedHasDraft = false;

function readSnapshot(): boolean {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(GUEST_DRAFT_STORAGE_KEY);
  } catch {
    return false;
  }

  if (raw !== cachedRaw) {
    cachedRaw = raw;
    const draft = raw ? parseGuestDraft(JSON.parse(raw)) : null;
    // Two gates, and the second is the one that matters. Stale drafts were
    // already refused on age. But `localStorage` outlives its author: an
    // anonymous visitor could build an invoice — their business, their client's
    // name and address — and the next person to sign in on this machine was
    // shown it and could open it. A draft is only offered to the browsing
    // session that wrote it; anything else, including a draft written before
    // tokens existed, is treated as someone else's.
    const own = draft && isOwnSessionDraft(draft) ? draft : null;
    const live = own && !isStaleDraft(own) ? own : null;
    cachedHasDraft = live !== null;
    cachedDraftName = live?.client.companyName.trim() || null;
  }
  return cachedHasDraft;
}

function serverSnapshot(): boolean {
  return false;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(DISCARD_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(DISCARD_EVENT, onChange);
  };
}

export function ResumeDraftBanner() {
  const hasDraft = React.useSyncExternalStore(subscribe, readSnapshot, serverSnapshot);

  if (!hasDraft) return null;

  const forWhom = cachedDraftName ? ` for ${cachedDraftName}` : "";

  const discard = () => {
    try {
      window.localStorage.removeItem(GUEST_DRAFT_STORAGE_KEY);
    } catch {
      // A storage that refuses us has nothing to discard anyway.
    }
    window.dispatchEvent(new Event(DISCARD_EVENT));
  };

  return (
    <div className="mb-lg flex flex-wrap items-center justify-between gap-sm rounded-sm border border-hairline bg-canvas-parchment px-md py-sm">
      <p className="text-caption text-ink">
        You have an unfinished invoice{forWhom}.{" "}
        <span className="text-ink-muted-80">It is saved in this browser.</span>
      </p>
      <div className="flex items-center gap-md">
        <button
          type="button"
          onClick={discard}
          className="text-caption text-ink-muted-48 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
        >
          Discard
        </button>
        <Link href="/setup/claim" className="text-caption-strong text-action">
          Finish it →
        </Link>
      </div>
    </div>
  );
}
