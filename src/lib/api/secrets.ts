import "server-only";

/**
 * Filesystem-backed secret storage for the API and integrations layer.
 *
 * **Why a file and not a table.** This build may not add migrations (see
 * `src/db/schema.ts`), and there is no existing column for API token records or
 * third-party OAuth credentials. `src/lib/email/credential-store.ts` set the
 * precedent for exactly this situation — SMTP transport settings live in
 * `.secrets/smtp.json` rather than a column that does not exist. This module is
 * the same idea, generalised: everything this feature owns (issued API tokens,
 * Xero client credentials, Xero OAuth token sets, Xero sync state) lives under
 * the same `.secrets/` directory, mode `0700`, files `0600`, written atomically
 * (temp file + rename) so a crash mid-write never truncates a live file.
 *
 * **Encryption at rest.** Set `API_SECRET_KEY` (32+ chars) and any value sealed
 * through `sealSecret` is encrypted with AES-256-GCM under a scrypt-derived key.
 * Without it, `sealSecret` stores the plaintext and says so via `encrypted:
 * false` — an unset key pretending to encrypt would be theatre.
 *
 * The columns this wants — an `api_tokens` table, and credential columns on an
 * `integration_connections` table — are reported upward (see the task's
 * `schemaChangesNeeded`) so a later migration can move this off disk.
 */

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const ENCRYPTION_PREFIX = "enc.v1.";
const KEY_LENGTH = 32;
const SELF_IGNORE = "*\n";

function resolveDir(override: string | undefined, fallback: string): string {
  const value = (override ?? "").trim();
  // turbopackIgnore: a runtime filesystem location (env var, or cwd + a
  // literal), never bundled data — see src/lib/email/paths.ts for the full
  // explanation of why this annotation is required.
  return value !== ""
    ? path.resolve(/* turbopackIgnore: true */ value)
    : path.resolve(/* turbopackIgnore: true */ process.cwd(), fallback);
}

/** Shared with the email module by convention (same `.secrets/` directory), not by import. */
export function secretsDir(): string {
  return resolveDir(process.env.MAIL_SECRETS_DIR ?? process.env.API_SECRETS_DIR, ".secrets");
}

export async function ensureSecretsDir(): Promise<string> {
  const dir = secretsDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });

  const ignorePath = path.join(dir, ".gitignore");
  try {
    await access(ignorePath, constants.F_OK);
  } catch {
    await writeFile(ignorePath, SELF_IGNORE, { encoding: "utf8", mode: 0o600 });
  }

  return dir;
}

function secretKey(salt: Buffer): Buffer | null {
  const raw = (process.env.API_SECRET_KEY ?? "").trim();
  if (raw.length < 16) return null;
  return scryptSync(raw, salt, KEY_LENGTH);
}

/** True when `API_SECRET_KEY` is set well enough to be used. */
export function encryptionAvailable(): boolean {
  return (process.env.API_SECRET_KEY ?? "").trim().length >= 16;
}

/** Encrypts `plaintext` when a key is configured; otherwise returns it verbatim. */
export function sealSecret(plaintext: string): { value: string; encrypted: boolean } {
  const salt = randomBytes(16);
  const key = secretKey(salt);
  if (!key) return { value: plaintext, encrypted: false };

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    value: [
      ENCRYPTION_PREFIX + salt.toString("base64"),
      iv.toString("base64"),
      tag.toString("base64"),
      ciphertext.toString("base64"),
    ].join("."),
    encrypted: true,
  };
}

export class SecretError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretError";
  }
}

/** Reverses `sealSecret`. Returns the value unchanged if it was never sealed. */
export function openSecret(value: string): string {
  if (!value.startsWith(ENCRYPTION_PREFIX)) return value;

  const parts = value.slice(ENCRYPTION_PREFIX.length).split(".");
  if (parts.length !== 4) {
    throw new SecretError("A stored secret is malformed. Re-enter it to fix this.");
  }
  const [saltB64, ivB64, tagB64, dataB64] = parts as [string, string, string, string];
  const key = secretKey(Buffer.from(saltB64, "base64"));
  if (!key) {
    throw new SecretError(
      "A stored secret is encrypted but API_SECRET_KEY is not set, so it cannot be read.",
    );
  }

  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SecretError(
      "A stored secret could not be decrypted — API_SECRET_KEY has changed. Re-enter it.",
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Atomic JSON file read/write                                                */
/* -------------------------------------------------------------------------- */

export async function readJsonFile<T>(filePath: string): Promise<T | null> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new SecretError(`${filePath} is not valid JSON.`);
  }
}

/** Written to a sibling temp file and renamed, so a crash mid-write cannot corrupt the file. */
export async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  const dir = await ensureSecretsDir();
  const temp = path.join(dir, `.${path.basename(filePath)}.${randomBytes(6).toString("hex")}.tmp`);
  await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  await rename(temp, filePath);
}

export async function deleteJsonFile(filePath: string): Promise<void> {
  try {
    await unlink(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
