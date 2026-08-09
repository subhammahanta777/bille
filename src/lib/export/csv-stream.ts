/**
 * Turns a dataset's rows into an RFC 4180 CSV byte stream, one record at a
 * time.
 *
 * The one rule this module exists to enforce: **the whole table is never in
 * memory at once.** `rows.ts` hands this an `AsyncIterable` that itself reads
 * the database in bounded pages; this module encodes each record as it
 * arrives and yields the bytes immediately, so the ceiling on memory is one
 * row (plus one page in flight upstream), not the table.
 *
 * Pure Node — no `server-only`, no database — so it can be driven by a plain
 * array in a unit test and by a live cursor in the route handler alike.
 */

import { Readable } from "node:stream";

import { UTF8_BOM, csvRow } from "./csv";
import { headerFor, projectRecord, type CsvRecord, type ExportDataset } from "./datasets";

const encoder = new TextEncoder();

/** The BOM, the header row, then one encoded row per record. */
export async function* streamCsvChunks(
  dataset: ExportDataset,
  records: AsyncIterable<CsvRecord> | Iterable<CsvRecord>,
): AsyncGenerator<Uint8Array> {
  yield encoder.encode(UTF8_BOM + csvRow(headerFor(dataset)));
  for await (const record of records) {
    yield encoder.encode(csvRow(projectRecord(dataset, record)));
  }
}

/**
 * The same stream as a Web `ReadableStream<Uint8Array>` — what a Next.js route
 * handler hands back as a `Response` body. Built through `Readable.from` /
 * `Readable.toWeb` so backpressure is real: a slow client makes the generator
 * (and, upstream, the database cursor) wait rather than buffering ahead of it.
 */
export function csvReadableStream(
  dataset: ExportDataset,
  records: AsyncIterable<CsvRecord> | Iterable<CsvRecord>,
): ReadableStream<Uint8Array> {
  return Readable.toWeb(Readable.from(streamCsvChunks(dataset, records))) as ReadableStream<Uint8Array>;
}
