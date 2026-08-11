/**
 * Resolving "how do we send mail" from the three places it can be answered.
 *
 * The identity half of the answer — the From name and address, the Reply-To,
 * the silent BCC — lives in the `settings` table, where §5 puts it and where
 * the rest of the application can read it. The *credential* half (host, port,
 * TLS, username, password) has no column in that table, so it lives in a
 * `0600` file managed by `./credential-store.ts`; see the note there.
 *
 * On top of both sits the environment, which always wins. A self-hosted
 * operator running under systemd or Docker wants to inject `SMTP_PASSWORD` as a
 * secret and never have it touch a disk this process writes to — and an
 * environment that is *partly* set must not silently blend with a half-finished
 * form, so the two are all-or-nothing per credential set.
 *
 * This module is **pure**. It takes the three inputs and returns the resolved
 * configuration plus the list of reasons it cannot be used, which is what the
 * settings screen renders as its "not configured" state. No I/O, so the
 * precedence rules are unit-tested rather than asserted.
 */

import {
  isSmtpConfigured,
  type ConfigSource,
  type EmailAddress,
  type EmailConfig,
  type EmailTemplateName,
  type SmtpCredentials,
} from "./types";

/** The credential half, as stored on disk. */
export interface StoredSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  allowInvalidCertificate: boolean;
  /** ISO instant of the last save, shown on the settings screen. */
  updatedAt: string;
  /** Whether `password` was encrypted at rest. Informational, for the UI. */
  encrypted?: boolean;
}

/** The identity half, as read from the `settings` row. */
export interface SettingsEmailFields {
  businessName: string | null;
  senderName: string | null;
  senderEmail: string | null;
  replyToEmail: string | null;
  bccEmail: string | null;
  contactEmail: string | null;
  website: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  defaultLocale: string | null;
}

export interface EnvEmailInput {
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_SECURE?: string;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
  SMTP_ALLOW_INVALID_CERT?: string;
  MAIL_FROM?: string;
  MAIL_FROM_NAME?: string;
  MAIL_REPLY_TO?: string;
}

export interface ResolveInput {
  stored: StoredSmtpConfig | null;
  env: EnvEmailInput;
  settings: SettingsEmailFields | null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmailAddress(value: string | null | undefined): boolean {
  return typeof value === "string" && EMAIL_PATTERN.test(value.trim());
}

function truthy(value: string | undefined): boolean {
  if (value === undefined) return false;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

function present(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * Ports carry a convention that is worth defaulting from: 465 is implicit TLS,
 * 587 and 25 are STARTTLS. Getting this backwards is the single most common
 * SMTP misconfiguration, so the form defaults from the port and the operator
 * can still override it.
 */
export function secureDefaultForPort(port: number): boolean {
  return port === 465;
}

/** The credential set held in the environment, when it is complete enough. */
function credentialsFromEnv(env: EnvEmailInput): SmtpCredentials | null {
  const host = present(env.SMTP_HOST);
  if (!host) return null;

  const port = Number.parseInt(present(env.SMTP_PORT) ?? "587", 10);
  const safePort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 587;

  return {
    host,
    port: safePort,
    secure: env.SMTP_SECURE === undefined ? secureDefaultForPort(safePort) : truthy(env.SMTP_SECURE),
    username: present(env.SMTP_USER) ?? "",
    password: env.SMTP_PASSWORD ?? "",
    allowInvalidCertificate: truthy(env.SMTP_ALLOW_INVALID_CERT),
  };
}

function credentialsFromStore(stored: StoredSmtpConfig | null): SmtpCredentials | null {
  if (!stored || present(stored.host) === null) return null;
  return {
    host: stored.host.trim(),
    port: stored.port,
    secure: stored.secure,
    username: stored.username ?? "",
    password: stored.password ?? "",
    allowInvalidCertificate: stored.allowInvalidCertificate ?? false,
  };
}

/** `Name <address>` or a bare address. */
export function parseAddress(input: string): EmailAddress | null {
  const value = input.trim();
  const angled = /^(.*)<([^<>]+)>$/.exec(value);
  if (angled) {
    const name = angled[1].trim().replace(/^"|"$/g, "");
    const address = angled[2].trim();
    return isEmailAddress(address) ? { name: name === "" ? undefined : name, address } : null;
  }
  return isEmailAddress(value) ? { address: value } : null;
}

export function formatAddress(address: EmailAddress): string {
  return address.name ? `${address.name} <${address.address}>` : address.address;
}

/**
 * The complete answer, with every reason it might be unusable spelled out.
 *
 * `problems` is written for the person reading the settings screen: each entry
 * is a sentence naming the missing thing, not a validation code.
 */
export function resolveEmailConfig({ stored, env, settings }: ResolveInput): EmailConfig {
  const envCredentials = credentialsFromEnv(env);
  const storedCredentials = credentialsFromStore(stored);
  const smtp = envCredentials ?? storedCredentials;
  const smtpSource: ConfigSource = envCredentials
    ? "environment"
    : storedCredentials
      ? "stored"
      : "default";

  /* From: MAIL_FROM beats the settings row, which beats the contact address. */
  const envFrom = present(env.MAIL_FROM);
  const parsedEnvFrom = envFrom ? parseAddress(envFrom) : null;
  const settingsFrom = present(settings?.senderEmail);
  const contactFrom = present(settings?.contactEmail);

  const fromName =
    present(env.MAIL_FROM_NAME) ??
    parsedEnvFrom?.name ??
    present(settings?.senderName) ??
    present(settings?.businessName) ??
    undefined;

  let from: EmailAddress | null = null;
  let fromSource: ConfigSource = "default";
  if (parsedEnvFrom) {
    from = { name: fromName, address: parsedEnvFrom.address };
    fromSource = "environment";
  } else if (isEmailAddress(settingsFrom)) {
    from = { name: fromName, address: settingsFrom as string };
    fromSource = "settings";
  } else if (isEmailAddress(contactFrom)) {
    from = { name: fromName, address: contactFrom as string };
    fromSource = "settings";
  }

  const envReplyTo = present(env.MAIL_REPLY_TO);
  const settingsReplyTo = present(settings?.replyToEmail);
  const replyTo = isEmailAddress(envReplyTo)
    ? (envReplyTo as string)
    : isEmailAddress(settingsReplyTo)
      ? (settingsReplyTo as string)
      : null;
  const replyToSource: ConfigSource = isEmailAddress(envReplyTo)
    ? "environment"
    : isEmailAddress(settingsReplyTo)
      ? "settings"
      : "default";

  const bccCandidate = present(settings?.bccEmail);
  const bcc = isEmailAddress(bccCandidate) ? (bccCandidate as string) : null;

  const problems: string[] = [];
  if (!smtp) {
    problems.push("No SMTP server is configured, so nothing can be transmitted.");
  } else {
    if (smtp.port <= 0 || smtp.port > 65535) problems.push("The SMTP port is not a valid port number.");
    if (smtp.username !== "" && smtp.password === "") {
      problems.push("An SMTP username is set but its password is missing.");
    }
  }
  if (!from) {
    problems.push(
      "No sender address is set. Add one under “From address” — most servers reject mail without it.",
    );
  }
  if (bccCandidate !== null && bcc === null) {
    problems.push("The BCC address is not a valid email address, so it is being ignored.");
  }

  return {
    smtp,
    from: from ?? { name: fromName, address: "" },
    replyTo,
    bcc,
    problems,
    sources: { smtp: smtpSource, from: fromSource, replyTo: replyToSource },
  };
}

/**
 * The 4 "system" kinds — triggered by the platform itself, about a user's
 * relationship to the platform (verifying an address, accepting an invite,
 * resetting a password, being told about a security event) rather than about
 * a business's own invoicing. These must never depend on any per-business
 * SMTP configuration: they always send from the platform's own address. The
 * remaining 2 kinds (`document_delivery`, `payment_reminder`) are a business
 * sending its own mail to its own clients and correctly keep the per-business
 * path via `resolveEmailConfig` above.
 */
const SYSTEM_EMAIL_TEMPLATE_NAMES: ReadonlySet<EmailTemplateName> = new Set([
  "verification",
  "invitation",
  "password_reset",
  "security_notice",
]);

export function isSystemEmailTemplate(template: EmailTemplateName): boolean {
  return SYSTEM_EMAIL_TEMPLATE_NAMES.has(template);
}

/** The platform's own SMTP identity, read from `SYSTEM_*` env vars. */
export interface SystemEnvEmailInput {
  SYSTEM_SMTP_HOST?: string;
  SYSTEM_SMTP_PORT?: string;
  SYSTEM_SMTP_USERNAME?: string;
  SYSTEM_SMTP_PASSWORD?: string;
  SYSTEM_SMTP_SECURE?: string;
  SYSTEM_MAIL_FROM_NAME?: string;
  SYSTEM_MAIL_FROM_ADDRESS?: string;
}

/**
 * The platform's own transport config (Titan Email on finvoyce.com), used for
 * the 4 system kinds. Pure, like `resolveEmailConfig` above — deliberately
 * takes no `stored`/`settings` input, because these kinds must never resolve
 * anything from a business's own configuration. `problems` is populated the
 * same way so `send.ts` can decide (env-aware) whether an incomplete config
 * is a dev-mailbox fallback or a loud production failure.
 */
export function resolveSystemEmailConfig(env: SystemEnvEmailInput): EmailConfig {
  const host = present(env.SYSTEM_SMTP_HOST);
  const port = Number.parseInt(present(env.SYSTEM_SMTP_PORT) ?? "587", 10);
  const safePort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 587;

  const smtp: SmtpCredentials | null = host
    ? {
        host,
        port: safePort,
        secure:
          env.SYSTEM_SMTP_SECURE === undefined ? secureDefaultForPort(safePort) : truthy(env.SYSTEM_SMTP_SECURE),
        username: present(env.SYSTEM_SMTP_USERNAME) ?? "",
        password: env.SYSTEM_SMTP_PASSWORD ?? "",
        allowInvalidCertificate: false,
      }
    : null;

  const fromAddress = present(env.SYSTEM_MAIL_FROM_ADDRESS);
  // Account-lifecycle messages are Finvoyce product mail. Keeping this identity
  // in code prevents a stale deployment variable from silently misspelling
  // the public brand in every verification, reset and invitation message.
  const fromName = "Finvoyce";
  const from: EmailAddress | null = isEmailAddress(fromAddress)
    ? { name: fromName, address: fromAddress as string }
    : null;

  const problems: string[] = [];
  if (!smtp) {
    problems.push("No system SMTP server is configured (SYSTEM_SMTP_HOST).");
  } else {
    if (smtp.port <= 0 || smtp.port > 65535) problems.push("SYSTEM_SMTP_PORT is not a valid port number.");
    if (smtp.username !== "" && smtp.password === "") {
      problems.push("SYSTEM_SMTP_USERNAME is set but SYSTEM_SMTP_PASSWORD is missing.");
    }
  }
  if (!from) {
    problems.push("No system sender address is set (SYSTEM_MAIL_FROM_ADDRESS).");
  }

  return {
    smtp,
    from: from ?? { name: fromName, address: "" },
    replyTo: null,
    bcc: null,
    problems,
    sources: { smtp: "environment", from: "environment", replyTo: "default" },
  };
}

/** Postal address lines for the email footer, blanks removed. */
export function addressLinesFrom(settings: SettingsEmailFields | null): string[] {
  return [
    present(settings?.addressLine1),
    present(settings?.addressLine2),
    [present(settings?.city), present(settings?.region), present(settings?.postalCode)]
      .filter(Boolean)
      .join(" "),
    present(settings?.country),
  ].filter((line): line is string => Boolean(line && line.trim() !== ""));
}

/**
 * A configuration safe to render, log or serialise.
 *
 * The password never leaves this module in readable form. `hasPassword` is all
 * any screen needs to know.
 */
export interface RedactedSmtp {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  hasPassword: boolean;
  allowInvalidCertificate: boolean;
}

/**
 * The one rule that decides whether a message is actually transmitted: outside
 * production, or whenever SMTP is not usable, it goes to the development
 * mailbox instead. Pure and exported so it can be asserted directly — this is
 * the rule that keeps a test run or a laptop's `next dev` from ever reaching a
 * real address, so it gets its own test rather than living only as a
 * conditional inside `send.ts`.
 */
export function shouldUseMailbox(nodeEnv: string, config: EmailConfig): boolean {
  return nodeEnv !== "production" || !isSmtpConfigured(config);
}

export function redactSmtp(smtp: SmtpCredentials | null): RedactedSmtp | null {
  if (!smtp) return null;
  return {
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    username: smtp.username,
    hasPassword: smtp.password !== "",
    allowInvalidCertificate: smtp.allowInvalidCertificate,
  };
}
