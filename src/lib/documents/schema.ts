/**
 * The document editor's contract: what the browser may send, and the shape the
 * form state comes back in.
 *
 * Pure — zod and the money engine only — because the editor is a client
 * component and validates the same schema the Server Action does. The browser's
 * copy is a courtesy that saves a round trip; the server's copy is the one that
 * counts, and they cannot drift because there is one definition.
 */

import { z } from "zod";

import { calculateDocumentTotals, type DocumentTotals } from "@/lib/money/totals";

import { LAYOUT_TEMPLATE_KEYS } from "@/lib/settings/schema";

import { DOCUMENT_TYPES, PAYMENT_METHODS, type DocumentType, type PaymentMethod } from "./types";

/*
 * `z.enum` wants a non-empty tuple; both lists are declared `readonly T[]` so
 * that every other consumer can map over them. The cast re-states what the
 * literal already guarantees and keeps the inferred zod output as the schema
 * union rather than a bare `string`.
 */
const documentTypeValues = DOCUMENT_TYPES as unknown as [DocumentType, ...DocumentType[]];
const paymentMethodValues = PAYMENT_METHODS as unknown as [PaymentMethod, ...PaymentMethod[]];

/** A decimal in major units: "1200", "1200.50", "0.0125". Sign allowed. */
const DECIMAL = /^-?\d{1,12}(\.\d{1,6})?$/;
/** A percentage out of 100, up to four decimal places. */
const PERCENT = /^\d{1,3}(\.\d{1,4})?$/;

const decimalString = (message: string) =>
  z
    .string()
    .trim()
    .regex(DECIMAL, message);

const percentString = (message: string) =>
  z
    .string()
    .trim()
    .regex(PERCENT, message)
    .refine((value) => Number(value) <= 100, message);

export const lineInputSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  description: z
    .string()
    .trim()
    .min(1, "Every line needs a description.")
    .max(500, "That description is too long."),
  quantity: decimalString("Quantity must be a number, e.g. 1 or 7.5"),
  unit: z.string().trim().max(30).optional().default(""),
  unitPrice: decimalString("Unit price must be a number, e.g. 850 or 0.0125"),
  discountPercent: percentString("Discount must be between 0 and 100.").optional().default("0"),
  taxRatePercent: percentString("Tax rate must be between 0 and 100.").default("0"),
});

export type LineInput = z.infer<typeof lineInputSchema>;

/**
 * A draft is "changed freely" per the editor's own copy — the description is
 * the one thing worth typing before the rest exists, so unlike the issued-form
 * schema below, an empty one must not block a draft save. Quantity/unit price
 * still validate: `blankLine()` seeds both with values that already pass, so
 * this never blocks the untouched-form save that motivated it.
 */
const draftLineInputSchema = lineInputSchema.extend({
  description: z.string().trim().max(500, "That description is too long."),
});

const documentBaseSchema = z.object({
  documentType: z.enum(documentTypeValues),
  clientId: z.string().uuid("Choose a client.").nullable().optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid issue date."),
  deliveryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid delivery date.")
    .optional()
    .or(z.literal("")),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid due date.")
    .optional()
    .or(z.literal("")),
  currency: z.string().regex(/^[A-Z]{3}$/, "Currency must be a three-letter code."),
  reference: z.string().trim().max(120).optional().default(""),
  notes: z.string().trim().max(4000).optional().default(""),
  footerText: z.string().trim().max(2000).optional().default(""),
  paymentInstructions: z.string().trim().max(2000).optional().default(""),
  depositPercent: percentString("Deposit must be between 0 and 100.").optional().or(z.literal("")),
  themeId: z.string().uuid().optional().or(z.literal("")),
  brandAssetId: z.string().uuid().optional().or(z.literal("")),
  layoutTemplateKey: z.enum(LAYOUT_TEMPLATE_KEYS).optional().or(z.literal("")),
});

const dueDateNotBeforeIssueDate = {
  message: "The due date cannot be before the issue date.",
  path: ["dueDate"],
};
const dueDateRefinement = (value: { issueDate: string; dueDate?: string }) =>
  !value.dueDate || !value.issueDate || value.dueDate >= value.issueDate;

/*
 * The array needs a ceiling as much as a floor. Every *field* inside a line is
 * capped, but the list itself was not: a signed-in caller posting the payload
 * directly could send thousands of lines and make everything downstream —
 * `totalsFor`, the live preview render, the PDF, the emailed copy — as
 * expensive as they chose, on a single small instance shared by every tenant.
 * A bound on the input is the only place that cost can be refused cheaply.
 *
 * 200 because it is far past any invoice a human sends (the editor's own line
 * list stops being usable long before it) while still totalling and paginating
 * in milliseconds, so it can never be the reason a real document is rejected.
 */
const MAX_LINES = 200;
const TOO_MANY_LINES = `A document can have at most ${MAX_LINES} lines.`;

export const documentInputSchema = documentBaseSchema
  .extend({
    lines: z.array(lineInputSchema).min(1, "Add at least one line.").max(MAX_LINES, TOO_MANY_LINES),
  })
  .refine(dueDateRefinement, dueDateNotBeforeIssueDate);

export type DocumentInput = z.infer<typeof documentInputSchema>;

/** What `saveDocumentAction` validates a `draft` intent against — see `draftLineInputSchema`. */
export const documentDraftInputSchema = documentBaseSchema
  .extend({
    lines: z
      .array(draftLineInputSchema)
      .min(1, "Add at least one line.")
      .max(MAX_LINES, TOO_MANY_LINES),
  })
  .refine(dueDateRefinement, dueDateNotBeforeIssueDate);

/**
 * Totals for a validated input. One function, called by the editor to draw the
 * summary and by the action to write the columns, so what is shown and what is
 * stored can never disagree.
 */
export function totalsFor(input: {
  currency: string;
  lines: readonly LineInput[];
  depositPercent?: string;
}): DocumentTotals {
  return calculateDocumentTotals({
    currency: input.currency,
    lines: input.lines.map((line) => ({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent || "0",
      taxRatePercent: line.taxRatePercent || "0",
    })),
    deposit:
      input.depositPercent && input.depositPercent !== "" && Number(input.depositPercent) > 0
        ? { percent: input.depositPercent }
        : undefined,
  });
}

/* -------------------------------------------------------------------------- */
/* Editor lines                                                               */
/* -------------------------------------------------------------------------- */

/**
 * A line as the editor holds it: the validated shape plus a stable React key.
 *
 * This lives here, not in the editor component, because a Server Component has
 * to build the opening line of a brand-new document — and a function exported
 * from a `"use client"` module cannot be *called* on the server, only rendered.
 * Next fails that with "Attempted to call blankLine() from the server".
 */
export interface EditorLine extends LineInput {
  key: string;
}

let lineCounter = 0;

/** A fresh empty line, pre-set to the account's default tax rate. */
export function blankLine(taxRatePercent: string): EditorLine {
  lineCounter += 1;
  return {
    key: `line-${lineCounter}`,
    productId: null,
    description: "",
    quantity: "1",
    unit: "",
    unitPrice: "0",
    discountPercent: "0",
    taxRatePercent,
  };
}

/* -------------------------------------------------------------------------- */
/* Form state                                                                 */
/* -------------------------------------------------------------------------- */

export interface DocumentFormState {
  status: "idle" | "error" | "success";
  message?: string;
  /** Keyed by field path, e.g. "clientId" or "lines.0.description". */
  fieldErrors?: Record<string, string>;
  /**
   * Set when the failure is the free-tier invoice cap, so the editor can offer
   * an upgrade link beside the message instead of a dead end. Harmless when
   * billing is off — the cap only fires while enforced, and the link just
   * points at the plans page regardless.
   */
  upgrade?: boolean;
}

export const emptyDocumentFormState: DocumentFormState = { status: "idle" };

/* -------------------------------------------------------------------------- */
/* Payments                                                                   */
/* -------------------------------------------------------------------------- */

export const paymentInputSchema = z.object({
  documentId: z.string().uuid(),
  amount: decimalString("Enter the amount received, e.g. 1200.00"),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date."),
  method: z.enum(paymentMethodValues),
  reference: z.string().trim().max(120).optional().default(""),
  notes: z.string().trim().max(1000).optional().default(""),
});

export type PaymentInput = z.infer<typeof paymentInputSchema>;

export interface PaymentFormState {
  status: "idle" | "error" | "success";
  message?: string;
}

export const emptyPaymentFormState: PaymentFormState = { status: "idle" };

/* -------------------------------------------------------------------------- */
/* Attachments                                                                */
/* -------------------------------------------------------------------------- */

export interface AttachmentFormState {
  status: "idle" | "error" | "success";
  message?: string;
}

export const emptyAttachmentFormState: AttachmentFormState = { status: "idle" };
