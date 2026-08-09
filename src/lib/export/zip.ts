/**
 * A minimal streaming ZIP writer.
 *
 * The backup archive (§5.1.4, §6) has to bundle several large CSVs and a
 * directory of uploaded images, and none of that should sit fully in memory at
 * once. No zip library is installed (the dependency list is fixed for this
 * project — see the exports task brief), so this writes the container format
 * directly: it is a well-documented binary layout and Node's `node:zlib`
 * already has everything the job needs (`crc32`, taken incrementally per
 * chunk).
 *
 * `ponytail:` entries are stored, not deflated — `method = 0` throughout. CSV
 * and PNG/JPEG data both compress unevenly (CSV well, images barely at all)
 * and a self-hosted business's few thousand rows are not a size problem worth
 * the extra bookkeeping. Swap `method` to 8 and pipe each chunk through
 * `zlib.deflateRawSync` if archive size ever becomes a complaint.
 *
 * Every entry is written with the *streaming* general-purpose flag (bit 3):
 * the local header is emitted with zero'd crc/sizes, the real values follow in
 * a data descriptor once the last chunk of that entry has been seen. That is
 * what lets an entry's bytes be produced by an async generator — a CSV cursor,
 * a file read — without knowing its length up front. No entry in practice
 * approaches the 4 GiB (ZIP64) ceiling, so this does not implement ZIP64.
 */

import { crc32 } from "node:zlib";

/** One file going into the archive. `data` is consumed exactly once, in order. */
export interface ZipEntryInput {
  /** Forward-slash path inside the archive, e.g. `"data/clients.csv"`. */
  name: string;
  data: AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
}

const LOCAL_FILE_SIGNATURE = 0x04034b50;
const DATA_DESCRIPTOR_SIGNATURE = 0x08074b50;
const CENTRAL_FILE_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;

/** Streaming (bit 3) + UTF-8 filenames (bit 11, "language encoding flag"). */
const GENERAL_PURPOSE_FLAGS = 0x0008 | 0x0800;

const VERSION_NEEDED = 20; // 2.0 — store method, no encryption, no zip64.
const METHOD_STORE = 0;

/** MS-DOS date/time packed the way the format requires. No entry needs mtime precision. */
function dosDateTime(date: Date): { time: number; date: number } {
  const time =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2)) & 0x1f);
  const dosYear = Math.max(0, date.getFullYear() - 1980) & 0x7f;
  const day = ((dosYear << 9) | (((date.getMonth() + 1) & 0xf) << 5) | (date.getDate() & 0x1f)) & 0xffff;
  return { time, date: day };
}

function toBuffer(chunk: Uint8Array): Buffer {
  return Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
}

/**
 * Yields the archive as a sequence of `Buffer` chunks, one ZIP entry per input
 * in `entries`, followed by the central directory and end-of-central-directory
 * record. Consumes each entry's `data` fully before moving to the next.
 */
export async function* zipStream(
  entries: AsyncIterable<ZipEntryInput> | Iterable<ZipEntryInput>,
): AsyncGenerator<Buffer> {
  const { time, date } = dosDateTime(new Date());
  const central: Buffer[] = [];
  let offset = 0;

  for await (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name, "utf8");
    const localHeaderOffset = offset;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL_FILE_SIGNATURE, 0);
    local.writeUInt16LE(VERSION_NEEDED, 4);
    local.writeUInt16LE(GENERAL_PURPOSE_FLAGS, 6);
    local.writeUInt16LE(METHOD_STORE, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(0, 14); // crc-32 — in the data descriptor instead.
    local.writeUInt32LE(0, 18); // compressed size — ditto.
    local.writeUInt32LE(0, 22); // uncompressed size — ditto.
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28); // extra field length.
    yield local;
    yield nameBuffer;
    offset += local.length + nameBuffer.length;

    let crc = 0;
    let size = 0;
    for await (const chunk of entry.data) {
      const buffer = toBuffer(chunk);
      if (buffer.length === 0) continue;
      crc = crc32(buffer, crc);
      size += buffer.length;
      offset += buffer.length;
      yield buffer;
    }

    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(DATA_DESCRIPTOR_SIGNATURE, 0);
    descriptor.writeUInt32LE(crc >>> 0, 4);
    descriptor.writeUInt32LE(size, 8); // compressed size == size: store method.
    descriptor.writeUInt32LE(size, 12);
    yield descriptor;
    offset += descriptor.length;

    const centralEntry = Buffer.alloc(46 + nameBuffer.length);
    centralEntry.writeUInt32LE(CENTRAL_FILE_SIGNATURE, 0);
    centralEntry.writeUInt16LE(VERSION_NEEDED, 4); // version made by.
    centralEntry.writeUInt16LE(VERSION_NEEDED, 6); // version needed to extract.
    centralEntry.writeUInt16LE(GENERAL_PURPOSE_FLAGS, 8);
    centralEntry.writeUInt16LE(METHOD_STORE, 10);
    centralEntry.writeUInt16LE(time, 12);
    centralEntry.writeUInt16LE(date, 14);
    centralEntry.writeUInt32LE(crc >>> 0, 16);
    centralEntry.writeUInt32LE(size, 20);
    centralEntry.writeUInt32LE(size, 24);
    centralEntry.writeUInt16LE(nameBuffer.length, 28);
    centralEntry.writeUInt16LE(0, 30); // extra field length.
    centralEntry.writeUInt16LE(0, 32); // file comment length.
    centralEntry.writeUInt16LE(0, 34); // disk number start.
    centralEntry.writeUInt16LE(0, 36); // internal file attributes.
    centralEntry.writeUInt32LE(0o644 << 16, 38); // external attributes: unix -rw-r--r--.
    centralEntry.writeUInt32LE(localHeaderOffset, 42);
    nameBuffer.copy(centralEntry, 46);
    central.push(centralEntry);
  }

  const centralDirectoryOffset = offset;
  let centralDirectorySize = 0;
  for (const record of central) {
    yield record;
    centralDirectorySize += record.length;
  }

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(END_OF_CENTRAL_DIRECTORY_SIGNATURE, 0);
  eocd.writeUInt16LE(0, 4); // this disk.
  eocd.writeUInt16LE(0, 6); // disk with central directory start.
  eocd.writeUInt16LE(central.length, 8); // entries on this disk.
  eocd.writeUInt16LE(central.length, 10); // entries total.
  eocd.writeUInt32LE(centralDirectorySize, 12);
  eocd.writeUInt32LE(centralDirectoryOffset, 16);
  eocd.writeUInt16LE(0, 20); // comment length.
  yield eocd;
}
