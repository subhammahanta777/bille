import "server-only";

/**
 * The SMTP credential store.
 *
 * **Why a file and not a column.** `docs/requirements.md` §5 says client
 * communication settings belong in the settings area, and §6 says "sensitive
 * credentials should be stored securely". The `settings` table already carries
 * the sender identity (`sender_name`, `sender_email`, `reply_to_email`,
 * `bcc_email`), keyed one row per business, and this module reads those from
 * there. What the table has no columns for is the transport itself — host,
 * port, TLS, username, password — and this build may not add migrations.
 * Rather than smuggle a credential into a text column meant for something
 * else, the transport half is written to `.secrets/smtp.<businessId>.json`
 * with mode `0600` inside a `0700` directory, in the same spirit as the
 * `.env.local` sitting beside it — one file per business, since each business
 * sends as itself and must never be able to read or overwrite another
 * business's SMTP credentials. The columns this wants are reported upward so a
 * later migration can move it into the row it belongs in.
 *
 * **Encryption at rest.** Set `MAIL_SECRET_KEY` and the password is sealed with
 * AES-256-GCM under a scrypt-derived key before it is written. Without that
 * variable the password is stored as text and the settings screen says so in
 * as many words — an encryption key kept next to the ciphertext would be
 * theatre, and telling the operator the truth is worth more than the pretence.
 *
 * Nothing here ever hard-codes a credential, and nothing here ever logs one.
 */

import { randomBytes, createCipheriv, createDecipheriv, scryptSync, timingSafeEqual } from "node:crypto";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { StoredSmtpConfig } from "./config";
import { ensureSecretsDir, smtpConfigPath } from "./paths";

const ENCRYPTION_PREFIX = "enc.v1.";
const KEY_LENGTH = 32;

function secretKey(salt: Buffer): Buffer | null {
  const raw = (process.env.MAIL_SECRET_KEY ?? "").trim();
  if (raw.length < 16) return null;
  return scryptSync(raw, salt, KEY_LENGTH);
}

/** True when `MAIL_SECRET_KEY` is set well enough to be used. */
export function encryptionAvailable(): boolean {
  return (process.env.MAIL_SECRET_KEY ?? "").trim().length >= 16;
}

function seal(plaintext: string): { value: string; encrypted: boolean } {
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

class CredentialError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CredentialError";
  }
}

function open(value: string): string {
  if (!value.startsWith(ENCRYPTION_PREFIX)) return value;

  const parts = value.slice(ENCRYPTION_PREFIX.length).split(".");
  if (parts.length !== 4) {
    throw new CredentialError("The stored SMTP password is malformed. Re-enter it to fix this.");
  }
  const [saltB64, ivB64, tagB64, dataB64] = parts;
  const key = secretKey(Buffer.from(saltB64, "base64"));
  if (!key) {
    throw new CredentialError(
      "The stored SMTP password is encrypted but MAIL_SECRET_KEY is not set, so it cannot be read.",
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
    throw new CredentialError(
      "The stored SMTP password could not be decrypted — MAIL_SECRET_KEY has changed. Re-enter the password.",
    );
  }
}

/** What the settings form hands over. The password is optional on re-save. */
export interface SmtpCredentialInput {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  /** `null` keeps whatever is already stored, so the form never echoes it. */
  password: string | null;
  allowInvalidCertificate: boolean;
}

interface StoredFile {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  allowInvalidCertificate: boolean;
  updatedAt: string;
}

function isStoredFile(value: unknown): value is StoredFile {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.host === "string" && typeof row.port === "number";
}

/** The stored credentials for `businessId`, decrypted, or null when nothing has been saved. */
export async function readStoredSmtpConfig(businessId: string): Promise<StoredSmtpConfig | null> {
  let raw: string;
  try {
    raw = await readFile(smtpConfigPath(businessId), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CredentialError(
      `The SMTP credential file at ${smtpConfigPath(businessId)} is not valid JSON. Delete it and save the settings again.`,
    );
  }

  if (!isStoredFile(parsed)) return null;

  const wasEncrypted = parsed.password.startsWith(ENCRYPTION_PREFIX);

  return {
    host: parsed.host,
    port: parsed.port,
    secure: Boolean(parsed.secure),
    username: parsed.username ?? "",
    password: open(parsed.password ?? ""),
    allowInvalidCertificate: Boolean(parsed.allowInvalidCertificate),
    updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    encrypted: wasEncrypted,
  };
}

/**
 * Write the credential file atomically.
 *
 * Written to a sibling temp file and renamed, so a crash mid-write leaves the
 * previous credentials intact rather than a truncated file that would take
 * sending down until somebody notices.
 */
export async function writeStoredSmtpConfig(
  businessId: string,
  input: SmtpCredentialInput,
): Promise<{ encrypted: boolean }> {
  const existing = await readStoredSmtpConfig(businessId);
  const password = input.password ?? existing?.password ?? "";
  const sealed = seal(password);

  const file: StoredFile = {
    host: input.host.trim(),
    port: input.port,
    secure: input.secure,
    username: input.username.trim(),
    password: sealed.value,
    allowInvalidCertificate: input.allowInvalidCertificate,
    updatedAt: new Date().toISOString(),
  };

  const dir = await ensureSecretsDir();
  const target = smtpConfigPath(businessId);
  const temp = path.join(dir, `.smtp.${businessId}.${randomBytes(6).toString("hex")}.tmp`);

  await writeFile(temp, `${JSON.stringify(file, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  await rename(temp, target);

  return { encrypted: sealed.encrypted };
}

/** Forget the credentials entirely. Sending falls back to the dev mailbox. */
export async function clearStoredSmtpConfig(businessId: string): Promise<void> {
  try {
    await unlink(smtpConfigPath(businessId));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

/**
 * Constant-time comparison, used when a caller needs to know whether a
 * submitted password is the one already stored without leaking it by timing.
 */
export function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export { CredentialError };
