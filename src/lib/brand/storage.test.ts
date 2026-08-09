import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Two things are worth proving in isolation, per this module's own doc
 * comment: `absolutePathFor` really does refuse to escape the upload root,
 * and the R2-vs-local dispatch actually goes where the env vars say it
 * should — not just "it compiles". The local-disk round trip is exercised
 * against a throwaway temp directory, never the repo's real `uploads/`.
 */

vi.mock("server-only", () => ({}));

const s3State = vi.hoisted(() => ({
  send: vi.fn(),
}));

function commandMock() {
  return vi.fn().mockImplementation(function Command(this: { input: unknown }, input: unknown) {
    this.input = input;
  });
}

vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: vi.fn().mockImplementation(function S3Client() {
    return { send: s3State.send };
  }),
  PutObjectCommand: commandMock(),
  GetObjectCommand: commandMock(),
  DeleteObjectCommand: commandMock(),
  NoSuchKey: class NoSuchKey extends Error {},
}));

const R2_ENV_KEYS = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const;

function clearR2Env() {
  for (const key of R2_ENV_KEYS) delete process.env[key];
}

const BUSINESS_ID = "11111111-1111-4111-8111-111111111111";

describe("brand storage", () => {
  let uploadDir: string;

  beforeEach(async () => {
    vi.resetModules();
    s3State.send.mockReset();
    clearR2Env();
    uploadDir = await mkdtemp(path.join(tmpdir(), "bille-brand-test-"));
    process.env.BILLE_UPLOAD_DIR = uploadDir;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    clearR2Env();
    delete process.env.BILLE_UPLOAD_DIR;
    await rm(uploadDir, { recursive: true, force: true });
  });

  describe("absolutePathFor", () => {
    it("resolves a well-formed key under the upload root", async () => {
      const { absolutePathFor, UPLOAD_ROOT } = await import("./storage");
      const resolved = absolutePathFor(`brand/${BUSINESS_ID}/logo.png`);
      expect(resolved.startsWith(UPLOAD_ROOT)).toBe(true);
    });

    it("rejects parent-directory traversal", async () => {
      const { absolutePathFor, StoragePathError } = await import("./storage");
      expect(() => absolutePathFor("../../etc/passwd")).toThrow(StoragePathError);
      expect(() => absolutePathFor(`brand/${BUSINESS_ID}/../../../etc/passwd`)).toThrow(
        StoragePathError,
      );
    });

    it("rejects an absolute path", async () => {
      const { absolutePathFor, StoragePathError } = await import("./storage");
      expect(() => absolutePathFor("/etc/passwd")).toThrow(StoragePathError);
    });
  });

  describe("local-disk backend (no R2 env vars set)", () => {
    it("writes, reads back, and deletes the same bytes", async () => {
      const { writeBrandFile, readBrandFile, deleteBrandFile } = await import("./storage");
      const bytes = new TextEncoder().encode("fake png bytes");

      const key = await writeBrandFile(bytes, "png", BUSINESS_ID);
      expect(key).toMatch(new RegExp(`^brand/${BUSINESS_ID}/`));

      const read = await readBrandFile(key);
      expect(read?.toString()).toBe("fake png bytes");
      expect(s3State.send).not.toHaveBeenCalled();

      await deleteBrandFile(key);
      expect(await readBrandFile(key)).toBeNull();
    });

    it("returns null for a key with no file on disk", async () => {
      const { readBrandFile } = await import("./storage");
      expect(await readBrandFile(`brand/${BUSINESS_ID}/does-not-exist.png`)).toBeNull();
    });
  });

  describe("R2 backend (env vars set)", () => {
    beforeEach(() => {
      process.env.R2_ACCOUNT_ID = "test-account";
      process.env.R2_ACCESS_KEY_ID = "test-key";
      process.env.R2_SECRET_ACCESS_KEY = "test-secret";
      process.env.R2_BUCKET = "test-bucket";
    });

    it("writes through the S3 client instead of local disk", async () => {
      s3State.send.mockResolvedValueOnce({});
      const { writeBrandFile } = await import("./storage");

      const key = await writeBrandFile(new TextEncoder().encode("bytes"), "png", BUSINESS_ID);

      expect(s3State.send).toHaveBeenCalledTimes(1);
      expect(s3State.send.mock.calls[0]![0].input).toMatchObject({
        Bucket: "test-bucket",
        Key: key,
      });
    });

    it("treats NoSuchKey as a missing file, not an error", async () => {
      const { NoSuchKey } = await import("@aws-sdk/client-s3");
      s3State.send.mockRejectedValueOnce(new NoSuchKey({ message: "missing", $metadata: {} }));
      const { readBrandFile } = await import("./storage");

      await expect(readBrandFile(`brand/${BUSINESS_ID}/gone.png`)).resolves.toBeNull();
    });
  });

  it("refuses disposable local storage in production when R2 is incomplete", async () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.R2_ACCOUNT_ID = "test-account";
    const { writeBrandFile } = await import("./storage");

    await expect(
      writeBrandFile(new TextEncoder().encode("bytes"), "png", BUSINESS_ID),
    ).rejects.toThrow("R2 storage is not fully configured");
  });
});
