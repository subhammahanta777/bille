import "server-only";

/**
 * The nodemailer SMTP transport, built from a resolved `SmtpCredentials`.
 *
 * This module never decides *whether* to send — that is `send.ts`'s job,
 * because the dev-mailbox rule ("nothing may ever reach a real address in
 * development") has to hold even if this function is called correctly. It only
 * turns credentials into a transporter and reports what nodemailer says.
 */

import nodemailer from "nodemailer";
import type { SendMailOptions, SentMessageInfo, Transporter } from "nodemailer";

import type { SmtpCredentials } from "./types";

export function createTransport(smtp: SmtpCredentials): Transporter {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.username !== "" ? { user: smtp.username, pass: smtp.password } : undefined,
    tls: smtp.allowInvalidCertificate ? { rejectUnauthorized: false } : undefined,
    // A settings-screen "Send test email" click should fail fast, not hang the
    // request for nodemailer's much longer default socket timeout.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

export interface TransportCheckResult {
  ok: boolean;
  /** Nodemailer's own message, verbatim — the settings screen shows this exactly. */
  error: string | null;
}

/** `SMTP HELO`/auth round trip, no message sent. Used by "Test connection". */
export async function verifyTransport(smtp: SmtpCredentials): Promise<TransportCheckResult> {
  const transport = createTransport(smtp);
  try {
    await transport.verify();
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error: transportErrorMessage(error) };
  } finally {
    transport.close();
  }
}

/** Sends one message and reports nodemailer's outcome, unmodified. */
export async function deliverViaSmtp(
  smtp: SmtpCredentials,
  mail: SendMailOptions,
): Promise<{ ok: true; info: SentMessageInfo } | { ok: false; error: string; code: string | null }> {
  const transport = createTransport(smtp);
  try {
    const info = await transport.sendMail(mail);
    return { ok: true, info };
  } catch (error) {
    return { ok: false, error: transportErrorMessage(error), code: transportErrorCode(error) };
  } finally {
    transport.close();
  }
}

/**
 * The exact transport error, for a person debugging their mail server —
 * `error.response` (the server's own SMTP reply, when there is one) is more
 * useful than `error.message` alone, so both are included when they differ.
 */
function transportErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const response = (error as NodeJS.ErrnoException & { response?: string }).response;
    if (response && response.trim() !== "" && !error.message.includes(response)) {
      return `${error.message} — ${response.trim()}`;
    }
    return error.message;
  }
  return String(error);
}

function transportErrorCode(error: unknown): string | null {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}
