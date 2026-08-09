import { describe, expect, it } from "vitest";

import { csvReadableStream, streamCsvChunks } from "./csv-stream";
import { UTF8_BOM, csvDocument } from "./csv";
import { clientsDataset } from "./datasets";

// `ignoreBOM: true` because TextDecoder otherwise *swallows* a leading BOM on
// decode — a property of the decoder, not a claim that the encoder omitted it.
function decode(chunk: Uint8Array): string {
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(chunk);
}

async function drainWebStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return text;
}

async function* records(): AsyncGenerator<Record<string, string | null>> {
  yield { id: "1", company_name: "Acme, Inc." };
  yield { id: "2", company_name: 'Quote " marks' };
}

describe("streamCsvChunks", () => {
  it("matches csvDocument for the same header and rows", async () => {
    let assembled = "";
    for await (const chunk of streamCsvChunks(clientsDataset, records())) {
      assembled += decode(chunk);
    }

    const expected = csvDocument(
      clientsDataset.columns.map((c) => c.name),
      [
        clientsDataset.columns.map((c) => (c.name === "id" ? "1" : c.name === "company_name" ? "Acme, Inc." : null)),
        clientsDataset.columns.map((c) =>
          c.name === "id" ? "2" : c.name === "company_name" ? 'Quote " marks' : null,
        ),
      ],
    );

    expect(assembled).toBe(expected);
  });

  it("yields a header-only stream for zero records", async () => {
    async function* none(): AsyncGenerator<Record<string, string | null>> {
      // no rows
    }
    let assembled = "";
    for await (const chunk of streamCsvChunks(clientsDataset, none())) {
      assembled += decode(chunk);
    }
    expect(assembled.startsWith(UTF8_BOM)).toBe(true);
    expect(assembled).toBe(`${UTF8_BOM}${clientsDataset.columns.map((c) => c.name).join(",")}\r\n`);
  });
});

describe("csvReadableStream", () => {
  it("produces a Web ReadableStream with the same bytes as the generator", async () => {
    const stream = csvReadableStream(clientsDataset, records());
    const text = await drainWebStream(stream);
    expect(text).toContain("Acme, Inc.");
    expect(text.startsWith(UTF8_BOM)).toBe(true);
  });
});
