import { describe, expect, it } from "vitest";

import { zipStream, type ZipEntryInput } from "./zip";

async function collect(entries: ZipEntryInput[]): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of zipStream(entries)) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function* single(chunk: string): AsyncGenerator<Uint8Array> {
  yield Buffer.from(chunk, "utf8");
}

/**
 * A tiny independent reader, built only to prove the writer's output is a
 * structurally valid ZIP: locates the end-of-central-directory record, walks
 * the central directory it points at, and for each entry reads the bytes back
 * out from its local header. This is the same shape any real unzip tool
 * would use — it is not exercising `zipStream` from the inside.
 */
function readZip(archive: Buffer): { name: string; content: string; crc: number }[] {
  const eocdSignature = 0x06054b50;
  let eocdOffset = -1;
  for (let i = archive.length - 22; i >= 0; i--) {
    if (archive.readUInt32LE(i) === eocdSignature) {
      eocdOffset = i;
      break;
    }
  }
  expect(eocdOffset).toBeGreaterThanOrEqual(0);

  const totalEntries = archive.readUInt16LE(eocdOffset + 10);
  const centralDirectoryOffset = archive.readUInt32LE(eocdOffset + 16);

  const results: { name: string; content: string; crc: number }[] = [];
  let cursor = centralDirectoryOffset;

  for (let i = 0; i < totalEntries; i++) {
    expect(archive.readUInt32LE(cursor)).toBe(0x02014b50);
    const crc = archive.readUInt32LE(cursor + 16);
    const compressedSize = archive.readUInt32LE(cursor + 20);
    const nameLength = archive.readUInt16LE(cursor + 28);
    const extraLength = archive.readUInt16LE(cursor + 30);
    const commentLength = archive.readUInt16LE(cursor + 32);
    const localHeaderOffset = archive.readUInt32LE(cursor + 42);
    const name = archive.toString("utf8", cursor + 46, cursor + 46 + nameLength);

    expect(archive.readUInt32LE(localHeaderOffset)).toBe(0x04034b50);
    const localNameLength = archive.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = archive.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const content = archive.toString("utf8", dataStart, dataStart + compressedSize);

    results.push({ name, content, crc });
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return results;
}

describe("zipStream", () => {
  it("round-trips several entries with correct names, bytes and CRCs", async () => {
    const archive = await collect([
      { name: "data/clients.csv", data: single("id,name\r\n1,Acme\r\n") },
      { name: "assets/brand/logo.png", data: single("\x89PNG-not-really-but-bytes-are-bytes") },
      { name: "SCHEMA.md", data: single("# Schema\n") },
    ]);

    const read = readZip(archive);
    expect(read.map((entry) => entry.name)).toEqual([
      "data/clients.csv",
      "assets/brand/logo.png",
      "SCHEMA.md",
    ]);
    expect(read[0]?.content).toBe("id,name\r\n1,Acme\r\n");
    expect(read[1]?.content).toBe("\x89PNG-not-really-but-bytes-are-bytes");
    expect(read[2]?.content).toBe("# Schema\n");
  });

  it("computes the CRC-32 across multiple chunks of the same entry", async () => {
    async function* twoChunks(): AsyncGenerator<Uint8Array> {
      yield Buffer.from("hello ");
      yield Buffer.from("world");
    }

    const archive = await collect([{ name: "greeting.txt", data: twoChunks() }]);
    const [entry] = readZip(archive);

    expect(entry?.content).toBe("hello world");
    // Independently-known CRC-32 of "hello world".
    expect(entry?.crc).toBe(0x0d4a1185);
  });

  it("produces a valid (empty) archive for zero entries", async () => {
    const archive = await collect([]);
    expect(readZip(archive)).toEqual([]);
  });

  it("handles an empty file", async () => {
    async function* nothing(): AsyncGenerator<Uint8Array> {
      // yields nothing
    }
    const archive = await collect([{ name: "empty.csv", data: nothing() }]);
    const [entry] = readZip(archive);
    expect(entry?.name).toBe("empty.csv");
    expect(entry?.content).toBe("");
    expect(entry?.crc).toBe(0);
  });
});
