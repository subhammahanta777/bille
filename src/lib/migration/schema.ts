/**
 * What the browser may send to the preview and commit actions.
 *
 * Pure zod — no database, no `server-only` — so the wizard and the actions
 * validate against the identical contract. The mapping arrives as a loose
 * `{ field: columnIndex }` record and is narrowed with `sanitiseMapping`,
 * which drops anything that is not one of that dataset's known fields rather
 * than failing the whole request over a stray key.
 */

import { z } from "zod";

import { isWithinMigrationByteLimit, isDelimiter } from "./csv";
import { DATE_ORDERS, isDateOrder } from "./parse";
import { sanitiseMapping, type MigrationDataset } from "./fields";

const delimiterSchema = z.string().refine(isDelimiter, "Unrecognised column separator.");

function datasetInputSchema(dataset: MigrationDataset) {
  return z.object({
    csv: z.string().min(1, "Choose a file first.").refine(isWithinMigrationByteLimit, "That file is too large to import in one go."),
    delimiter: delimiterSchema,
    mapping: z
      .record(z.string(), z.number().int().min(0).max(1024))
      .transform((raw) => sanitiseMapping(dataset, raw)),
  });
}

const optionsSchema = z.object({
  dateOrder: z.string().refine(isDateOrder, "Unrecognised date order.").transform((v) => v as (typeof DATE_ORDERS)[number]),
  defaultCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a three-letter code."),
});

export const migrationInputSchema = z
  .object({
    clients: datasetInputSchema("clients").nullable(),
    documents: datasetInputSchema("documents").nullable(),
    options: optionsSchema,
  })
  .refine((value) => value.clients !== null || value.documents !== null, {
    message: "Choose a clients file, a documents file, or both.",
  });

export type MigrationInputPayload = z.input<typeof migrationInputSchema>;
