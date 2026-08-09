import "server-only";

/**
 * The development mailbox.
 *
 * Outside production, and whenever SMTP is not configured, mail is never
 * transmitted — it is written to `.mail/` instead: one `.eml` (the real,
 * RFC-5322 message, built by nodemailer's own `MailComposer` so the file opens
 * correctly in Mail.app/Thunderbird/Outlook) and one `.html` file (the body
 * alone, for a quick browser preview without an email client). `paths.ts` owns
 * *where* that directory is and how it stays out of git; this module only
 * writes into it.
 */

import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import MailComposer from "nodemailer/lib/mail-composer";
import type { SendMailOptions } from "nodemailer";

import { ensureMailboxDir } from "./paths";

function buildEml(mail: SendMailOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    new MailComposer(mail).compile().build((error, message) => {
      if (error) reject(error);
      else resolve(message);
    });
  });
}

/** Filesystem-safe slug from a subject line, truncated so paths stay sane. */
function slugify(subject: string): string {
  const slug = subject
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug === "" ? "email" : slug;
}

export interface MailboxWriteResult {
  emlPath: string;
  htmlPath: string;
}

/**
 * Writes one message to the dev mailbox. Returns the absolute paths written,
 * for `SendResult.mailboxPath` and for logging.
 */
export async function writeToMailbox(mail: SendMailOptions): Promise<MailboxWriteResult> {
  const dir = await ensureMailboxDir();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const base = `${stamp}-${slugify(String(mail.subject ?? ""))}-${randomUUID().slice(0, 8)}`;

  const emlPath = path.join(dir, `${base}.eml`);
  const htmlPath = path.join(dir, `${base}.html`);

  const eml = await buildEml(mail);
  await writeFile(emlPath, eml, { mode: 0o600 });
  await writeFile(htmlPath, String(mail.html ?? `<pre>${String(mail.text ?? "")}</pre>`), {
    encoding: "utf8",
    mode: 0o600,
  });

  return { emlPath, htmlPath };
}
