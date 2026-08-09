import { describe, expect, it } from "vitest";

import { EXPORT_DATASETS } from "./datasets";
import { buildSchemaMarkdown } from "./schema-doc";

describe("buildSchemaMarkdown", () => {
  const markdown = buildSchemaMarkdown(new Date("2026-04-14T09:00:00.000Z"));

  it("documents every dataset by label and file name", () => {
    for (const dataset of EXPORT_DATASETS) {
      expect(markdown).toContain(`## ${dataset.label}`);
      expect(markdown).toContain(`data/${dataset.id}.csv`);
    }
  });

  it("documents every column of every dataset", () => {
    for (const dataset of EXPORT_DATASETS) {
      for (const column of dataset.columns) {
        expect(markdown).toContain(`\`${column.name}\``);
      }
    }
  });

  it("states the RFC 4180 and formula-guard rules", () => {
    expect(markdown).toContain("RFC 4180");
    expect(markdown).toContain("byte-order mark");
    expect(markdown).toContain("leading apostrophe");
  });

  it("is stable for a given timestamp", () => {
    const again = buildSchemaMarkdown(new Date("2026-04-14T09:00:00.000Z"));
    expect(again).toBe(markdown);
  });
});
