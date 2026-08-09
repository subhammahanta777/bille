import "server-only";

/**
 * The SMTP credential store.
 *
 * **Postgres-backed.** One row per business in `smtp_credentials`
 * (`src/db/schema.ts`), migrated off `.secrets/smtp.<businessId>.json` —
 * Render's filesystem is disposable and a redeploy silently lost every
 * saved SMTP config. `business_id` is the primary key, so each business's
 * transport settings are isolated by the same foreign-key/cascade mechanism
 * as every other tenant-scoped table in this app.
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

import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { smtpCredentials } from "@/db/schema";

import type { StoredSmtpConfig } from "./config";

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

/** The stored credentials for `businessId`, decrypted, or null when nothing has been saved. */
export async function readStoredSmtpConfig(businessId: string): Promise<StoredSmtpConfig | null> {
  const [row] = await db
    .select()
    .from(smtpCredentials)
    .where(eq(smtpCredentials.businessId, businessId))
    .limit(1);
  if (!row) return null;

  const wasEncrypted = row.password.startsWith(ENCRYPTION_PREFIX);

  return {
    host: row.host,
    port: row.port,
    secure: row.secure,
    username: row.username,
    password: open(row.password),
    allowInvalidCertificate: row.allowInvalidCertificate,
    updatedAt: row.updatedAt.toISOString(),
    encrypted: wasEncrypted,
  };
}

/**
 * Upsert the credential row. `business_id` is the primary key, so this is a
 * single `INSERT ... ON CONFLICT DO UPDATE` — no read-then-write race between
 * two saves for the same business.
 */
export async function writeStoredSmtpConfig(
  businessId: string,
  input: SmtpCredentialInput,
): Promise<{ encrypted: boolean }> {
  const existing = await readStoredSmtpConfig(businessId);
  const password = input.password ?? existing?.password ?? "";
  const sealed = seal(password);

  await db
    .insert(smtpCredentials)
    .values({
      businessId,
      host: input.host.trim(),
      port: input.port,
      secure: input.secure,
      username: input.username.trim(),
      password: sealed.value,
      allowInvalidCertificate: input.allowInvalidCertificate,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: smtpCredentials.businessId,
      set: {
        host: input.host.trim(),
        port: input.port,
        secure: input.secure,
        username: input.username.trim(),
        password: sealed.value,
        allowInvalidCertificate: input.allowInvalidCertificate,
        updatedAt: new Date(),
      },
    });

  return { encrypted: sealed.encrypted };
}

/** Forget the credentials entirely. Sending falls back to the dev mailbox. */
export async function clearStoredSmtpConfig(businessId: string): Promise<void> {
  await db.delete(smtpCredentials).where(eq(smtpCredentials.businessId, businessId));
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
