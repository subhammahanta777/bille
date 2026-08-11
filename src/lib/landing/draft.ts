/**
 * The guest invoice draft — what a signed-out visitor builds on `/` before
 * there is an account to own it.
 *
 * Deliberately **pure**: zod and the money engine only, no `server-only`, no
 * database. The builder is a client component that holds this in
 * `localStorage`; the anonymous preview route and the claim action both
 * re-validate the same schema on the server. One definition, so the browser's
 * copy and the server's cannot drift — the same argument
 * `src/lib/documents/schema.ts` makes for the authenticated editor.
 *
 * Nothing here is written to the database while the visitor is anonymous.
 * A draft becomes rows only in `claimGuestDraftAction`, once a session exists
 * and there is a business to own them.
 */

import { z } from "zod";

import { DOCUMENT_TYPE_META } from "@/lib/documents/types";
import { LAYOUT_TEMPLATE_KEYS } from "@/lib/settings/schema";

/** Where the browser keeps the draft. Versioned so a shape change cannot half-load. */
export const GUEST_DRAFT_STORAGE_KEY = "bille.guest-draft.v1";

/**
 * A draft older than this is offered as "resume?" rather than trusted, and is
 * never silently rehydrated. A shared machine is the normal case for a public
 * landing page, and the previous visitor's client name and address are not
 * something to quietly hand to the next one.
 */
export const GUEST_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Hard cap on lines for the anonymous path only. `documentInputSchema`
 * deliberately has no upper bound — an authenticated user with a 400-line
 * invoice is a customer, not an attacker — but every render an anonymous
 * caller can trigger has to have a bounded cost.
 */
export const GUEST_MAX_LINES = 20;

/** Uploaded logos are re-encoded to PNG/JPEG and downscaled before they get here. */
export const GUEST_LOGO_MAX_BYTES = 400 * 1024;

/** A decimal in major units, matching `src/lib/documents/schema.ts`'s own rule. */
const DECIMAL = /^-?\d{1,12}(\.\d{1,6})?$/;
const PERCENT = /^\d{1,3}(\.\d{1,4})?$/;

const decimalString = (message: string) => z.string().trim().regex(DECIMAL, message);

const percentString = (message: string) =>
  z
    .string()
    .trim()
    .regex(PERCENT, message)
    .refine((value) => Number(value) <= 100, message);

const optionalText = (max: number) => z.string().trim().max(max).optional().default("");

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date.");

/**
 * A `data:` URI for a raster image, and nothing else.
 *
 * The renderer's whole no-network invariant rests on this: `renderDocumentPdf`
 * justifies `waitUntil: "load"` with no timeout on the grounds that "the logo
 * is an inlined `data:` URI". An `https:` or `file:` logo arriving from an
 * anonymous caller would turn every PDF render into a server-side fetch of the
 * caller's choosing. SVG is excluded too — it is a script-bearing document
 * format, not just pixels.
 */
export const guestLogoSchema = z
  .string()
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/, "Unsupported image.")
  .max(GUEST_LOGO_MAX_BYTES, "That image is too large.");

export const guestLineSchema = z.object({
  description: z.string().trim().max(500, "That description is too long."),
  quantity: decimalString("Quantity must be a number, e.g. 1 or 7.5"),
  unit: optionalText(30),
  unitPrice: decimalString("Unit price must be a number, e.g. 850 or 0.0125"),
  discountPercent: percentString("Discount must be between 0 and 100.").optional().default("0"),
  taxRatePercent: percentString("Tax rate must be between 0 and 100.").default("0"),
  /**
   * Whether this line should also become a catalogue `products` row when the
   * draft is claimed. Defaults on, so "add their details to products" is met,
   * but a one-off line ("Consultancy, March") can be left out of the catalogue
   * instead of becoming a permanent entry to delete later.
   */
  saveToCatalogue: z.boolean().default(true),
});

export type GuestLine = z.infer<typeof guestLineSchema>;

/** The issuing business, as typed on a marketing page. Mirrors `settings` columns. */
export const guestBusinessSchema = z.object({
  name: optionalText(200),
  email: z.string().trim().max(320).email("Enter a valid email.").optional().or(z.literal("")),
  phone: optionalText(50),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(120),
  postalCode: optionalText(40),
  country: optionalText(80),
  taxNumber: optionalText(60),
});

export const guestClientSchema = z.object({
  companyName: optionalText(200),
  contactPerson: optionalText(200),
  email: z.string().trim().max(320).email("Enter a valid email.").optional().or(z.literal("")),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(120),
  postalCode: optionalText(40),
  country: optionalText(80),
  taxNumber: optionalText(60),
});

export const guestDraftSchema = z.object({
  /**
   * Minted once, when the draft is first created, and carried through the
   * claim. The claim is not idempotent by nature — it spans a transaction, an
   * image decode and an object-store write — so a refresh mid-claim would
   * otherwise mint a second invoice. See `claimGuestDraftAction`.
   */
  claimId: z.string().uuid(),
  /** Epoch ms of the last edit. Drives the stale-draft prompt. */
  savedAt: z.number().int().nonnegative(),
  /**
   * Which browsing session built this. Compared against `sessionStorage` before
   * the draft is ever offered to a signed-in account — see
   * {@link isOwnSessionDraft}.
   *
   * Optional so a draft written before this field existed still parses. Such a
   * draft has no token, which {@link isOwnSessionDraft} treats as "not mine":
   * the absent case fails closed, which is the only safe direction for a
   * question about whose data this is.
   */
  sessionToken: z.string().min(1).max(64).optional(),

  business: guestBusinessSchema,
  client: guestClientSchema,

  currency: z.string().regex(/^[A-Z]{3}$/, "Currency must be a three-letter code."),
  issueDate: isoDate,
  dueDate: isoDate.optional().or(z.literal("")),
  reference: optionalText(120),
  notes: optionalText(4000),

  /** A key from `GUEST_THEME_PRESETS`, never a database uuid — there is no business yet. */
  themeKey: z.string().trim().max(40),
  /** Layout, independent of the theme's colours. `.default` so v1 drafts still parse. */
  layoutTemplateKey: z.enum(LAYOUT_TEMPLATE_KEYS).default("classic"),
  logo: guestLogoSchema.nullable().default(null),

  lines: z
    .array(guestLineSchema)
    .min(1, "Add at least one line.")
    .max(GUEST_MAX_LINES, `An invoice built here can carry up to ${GUEST_MAX_LINES} lines.`),
});

export type GuestDraft = z.infer<typeof guestDraftSchema>;

/** Every guest document is an invoice; the landing page offers no type picker. */
export const GUEST_DOCUMENT_TYPE = "invoice" as const;
export const GUEST_DOCUMENT_LABEL = DOCUMENT_TYPE_META[GUEST_DOCUMENT_TYPE].label;

/**
 * Parses whatever came out of `localStorage`, returning `null` rather than
 * throwing for anything that does not fit — a half-written key, a draft from
 * an older shape, or something another script put there.
 */
export function parseGuestDraft(value: unknown): GuestDraft | null {
  const parsed = guestDraftSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** True when the draft is old enough that it may belong to a previous visitor. */
export function isStaleDraft(draft: GuestDraft, now: number = Date.now()): boolean {
  return now - draft.savedAt > GUEST_DRAFT_MAX_AGE_MS;
}

/* -------------------------------------------------------------------------- */
/* Whose draft is this?                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Where the per-session token lives. `sessionStorage`, not `localStorage`, is
 * the whole mechanism: it is scoped to one tab and cleared when that tab's
 * session ends, which is the closest thing a browser offers to "the same person
 * is still here".
 */
export const GUEST_DRAFT_SESSION_KEY = "finvoyce.guest-draft.session";

/**
 * The token for this browsing session, minted on first use.
 *
 * Not a secret and not an identity — nothing is authorised by it. It answers
 * exactly one question: was this draft written by the session that is asking
 * for it back?
 */
export function currentSessionToken(): string | null {
  try {
    const existing = window.sessionStorage.getItem(GUEST_DRAFT_SESSION_KEY);
    if (existing) return existing;
    const minted = crypto.randomUUID();
    window.sessionStorage.setItem(GUEST_DRAFT_SESSION_KEY, minted);
    return minted;
  } catch {
    // A browser refusing storage cannot prove ownership, so nothing will be
    // offered. Losing a resume prompt is the right cost for that.
    return null;
  }
}

/**
 * Whether this draft belongs to the session asking for it.
 *
 * The guard exists because `localStorage` outlives its author. A visitor could
 * build an invoice anonymously — their business name, their client's name and
 * address — and the next person to sign in on that machine was shown it, and
 * could open it. The draft carried no notion of who made it, so the dashboard
 * offered whatever it found.
 *
 * A token that is absent, unreadable, or from a different session all answer
 * the same way: not yours. Every uncertain case fails closed.
 */
export function isOwnSessionDraft(draft: GuestDraft): boolean {
  if (!draft.sessionToken) return false;
  try {
    return window.sessionStorage.getItem(GUEST_DRAFT_SESSION_KEY) === draft.sessionToken;
  } catch {
    return false;
  }
}

/**
 * Drops the anonymous draft and this session's token.
 *
 * Called when the account changes — signing out is the case that matters, since
 * `sessionStorage` survives it and would otherwise hand the outgoing person's
 * draft to whoever signs in next in the same tab.
 */
export function forgetGuestDraft(): void {
  try {
    window.localStorage.removeItem(GUEST_DRAFT_STORAGE_KEY);
    window.sessionStorage.removeItem(GUEST_DRAFT_SESSION_KEY);
  } catch {
    // Nothing readable is nothing to forget.
  }
}
