import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  GUEST_DRAFT_SESSION_KEY,
  GUEST_DRAFT_STORAGE_KEY,
  currentSessionToken,
  forgetGuestDraft,
  isOwnSessionDraft,
  type GuestDraft,
} from "./draft";

/**
 * Who a guest draft belongs to.
 *
 * `localStorage` outlives its author. A visitor could build an invoice
 * anonymously — their business name, their client's name and address — and the
 * next person to sign in on that machine was shown "You have an unfinished
 * invoice for <that client>" and could open the whole thing. The draft carried
 * no record of who made it, so the dashboard offered whatever it found.
 *
 * The rule under test: a draft is offered only to the browsing session that
 * wrote it, and every uncertain case answers "not yours".
 */

/** Minimal object satisfying the fields these functions read. */
function draftWith(sessionToken?: string): GuestDraft {
  return { sessionToken } as unknown as GuestDraft;
}

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

/** A storage that throws on every access — private browsing, or a blocked origin. */
const hostileStorage = new Proxy({} as Storage, {
  get() {
    throw new Error("storage is unavailable");
  },
});

/**
 * These functions read `window.sessionStorage` / `window.localStorage` and
 * nothing else, so a two-property stand-in is the whole environment they need.
 * Cheaper and more honest than pulling in jsdom for two storage slots.
 */
function useStorages(session: Storage, local: Storage) {
  const w = (globalThis as { window?: unknown }).window ?? {};
  Object.defineProperty(w, "sessionStorage", { value: session, configurable: true });
  Object.defineProperty(w, "localStorage", { value: local, configurable: true });
  Object.defineProperty(globalThis, "window", { value: w, configurable: true, writable: true });
}

beforeEach(() => {
  useStorages(new MemoryStorage(), new MemoryStorage());
});

afterEach(() => {
  useStorages(new MemoryStorage(), new MemoryStorage());
});

describe("guest draft ownership", () => {
  it("offers a draft back to the session that wrote it", () => {
    const token = currentSessionToken();
    expect(token).not.toBeNull();
    expect(isOwnSessionDraft(draftWith(token!))).toBe(true);
  });

  it("refuses a draft written by a different session — the reported defect", () => {
    currentSessionToken(); // this session
    expect(isOwnSessionDraft(draftWith("a-previous-visitors-token"))).toBe(false);
  });

  it("refuses a draft that predates session tokens", () => {
    currentSessionToken();
    // An unstamped draft cannot prove ownership, so it must not be offered.
    expect(isOwnSessionDraft(draftWith(undefined))).toBe(false);
  });

  it("refuses everything when storage cannot be read", () => {
    useStorages(hostileStorage, hostileStorage);
    expect(isOwnSessionDraft(draftWith("any-token"))).toBe(false);
    expect(currentSessionToken()).toBeNull();
  });

  it("keeps the same token across calls within one session", () => {
    expect(currentSessionToken()).toBe(currentSessionToken());
  });

  it("does not recognise a draft after a fresh session starts", () => {
    const token = currentSessionToken()!;
    // A new tab, or the same tab after the browsing session ended: localStorage
    // survives, sessionStorage does not.
    useStorages(new MemoryStorage(), window.localStorage);
    expect(isOwnSessionDraft(draftWith(token))).toBe(false);
  });

  it("forgetGuestDraft clears both the draft and the token", () => {
    const token = currentSessionToken()!;
    window.localStorage.setItem(GUEST_DRAFT_STORAGE_KEY, JSON.stringify({ any: "draft" }));

    forgetGuestDraft();

    expect(window.localStorage.getItem(GUEST_DRAFT_STORAGE_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(GUEST_DRAFT_SESSION_KEY)).toBeNull();
    // And the old token no longer matches, so the draft cannot come back.
    expect(isOwnSessionDraft(draftWith(token))).toBe(false);
  });

  it("survives a hostile storage in forgetGuestDraft without throwing", () => {
    useStorages(hostileStorage, hostileStorage);
    expect(() => forgetGuestDraft()).not.toThrow();
  });
});
