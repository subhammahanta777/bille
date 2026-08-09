/**
 * Account-lifecycle templates: verification, invitation, password reset and
 * security notice (§3 — "Each user authenticates with their own credentials …
 * Password management and device/session control should be available to the
 * owner").
 *
 * These four share a spine. Each states what happened, offers exactly one
 * action, repeats that action as a copyable URL, and closes with the sentence
 * that matters most in a security email: what to do if this was not you. None
 * of them ever contains a password, and none of them asks the reader to reply
 * with one.
 */

import type {
  EmailBrand,
  InvitationData,
  PasswordResetData,
  RenderedEmail,
  SecurityNoticeData,
  VerificationData,
} from "../types";
import {
  button,
  detailTable,
  esc,
  fallbackLink,
  finePrint,
  greeting,
  heading,
  paragraph,
  quotedNote,
  renderLayout,
  renderTextLayout,
} from "./layout";

/** "in 24 hours" / "in 1 hour" — hours only, because that is what we issue. */
function inHours(hours: number): string {
  return hours === 1 ? "in 1 hour" : `in ${hours} hours`;
}

function inMinutes(minutes: number): string {
  return minutes === 1 ? "in 1 minute" : `in ${minutes} minutes`;
}

/** An ISO instant rendered in UTC, so a security record is unambiguous. */
function formatInstantUtc(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(date)} UTC`;
}

/* -------------------------------------------------------------------------- */

export function renderVerification(brand: EmailBrand, data: VerificationData): RenderedEmail {
  const expiry = data.expiresInHours ?? 24;
  const changed = Boolean(data.newAddress);

  const subject = changed
    ? `Confirm your new email address for ${brand.businessName}`
    : `Confirm your email address for ${brand.businessName}`;

  const opening = changed
    ? `Someone asked to change the email address on your ${esc(brand.businessName)} account to <strong>${esc(
        data.newAddress ?? "",
      )}</strong>. Confirm it from this address and the change takes effect.`
    : `Confirm this address and your ${esc(brand.businessName)} account is ready to use.`;

  const html = renderLayout({
    brand,
    preheader: `The link expires ${inHours(expiry)}.`,
    bodyHtml: [
      heading(changed ? "Confirm your new address" : "Confirm your email address"),
      paragraph(esc(greeting(data.name))),
      paragraph(opening),
      button("Confirm email address", data.verifyUrl),
      fallbackLink(data.verifyUrl),
      finePrint(
        `This link expires ${inHours(expiry)} and can be used once. If you did not ask for this, ignore this message — nothing changes until the link is opened.`,
      ),
    ].join("\n"),
  });

  const text = renderTextLayout({
    brand,
    lines: [
      greeting(data.name),
      "",
      changed
        ? `Someone asked to change the email address on your ${brand.businessName} account to ${data.newAddress ?? ""}. Confirm it from this address and the change takes effect.`
        : `Confirm this address and your ${brand.businessName} account is ready to use.`,
      "",
      "Confirm your email address:",
      data.verifyUrl,
      "",
      `This link expires ${inHours(expiry)} and can be used once.`,
      "If you did not ask for this, ignore this message — nothing changes until the link is opened.",
    ],
  });

  return { subject, html, text };
}

/* -------------------------------------------------------------------------- */

export function renderInvitation(brand: EmailBrand, data: InvitationData): RenderedEmail {
  const expiry = data.expiresInHours ?? 72;
  const subject = `${data.inviterName} invited you to ${brand.businessName}`;

  const html = renderLayout({
    brand,
    preheader: `You have been added as ${data.roleLabel.toLowerCase()}. The invitation expires ${inHours(expiry)}.`,
    bodyHtml: [
      heading(`Join ${brand.businessName}`),
      paragraph(esc(greeting(data.name))),
      paragraph(
        `<strong>${esc(data.inviterName)}</strong> has invited you to ${esc(
          brand.businessName,
        )} as <strong>${esc(data.roleLabel)}</strong>. Set a password and you are in.`,
      ),
      data.message ? quotedNote(data.message) : "",
      button("Accept the invitation", data.acceptUrl),
      fallbackLink(data.acceptUrl),
      finePrint(
        `The invitation expires ${inHours(expiry)}. If you were not expecting it, you can ignore this message and no account is created.`,
      ),
    ]
      .filter(Boolean)
      .join("\n"),
  });

  const text = renderTextLayout({
    brand,
    lines: [
      greeting(data.name),
      "",
      `${data.inviterName} has invited you to ${brand.businessName} as ${data.roleLabel}. Set a password and you are in.`,
      ...(data.message ? ["", `"${data.message}"`] : []),
      "",
      "Accept the invitation:",
      data.acceptUrl,
      "",
      `The invitation expires ${inHours(expiry)}.`,
      "If you were not expecting it, ignore this message and no account is created.",
    ],
  });

  return { subject, html, text };
}

/* -------------------------------------------------------------------------- */

export function renderPasswordReset(brand: EmailBrand, data: PasswordResetData): RenderedEmail {
  const expiry = data.expiresInMinutes ?? 60;
  const subject = `Reset your ${brand.businessName} password`;

  const html = renderLayout({
    brand,
    preheader: `The reset link expires ${inMinutes(expiry)}.`,
    bodyHtml: [
      heading("Reset your password"),
      paragraph(esc(greeting(data.name))),
      paragraph(
        `We received a request to reset the password on your ${esc(
          brand.businessName,
        )} account. Choose a new one here.`,
      ),
      button("Choose a new password", data.resetUrl),
      fallbackLink(data.resetUrl),
      data.requestedFromIp
        ? finePrint(`The request came from ${esc(data.requestedFromIp)}.`)
        : "",
      finePrint(
        `The link expires ${inMinutes(expiry)} and can be used once. <strong>If you did not request this, no action is needed</strong> — your password has not changed. Nobody at ${esc(
          brand.businessName,
        )} will ever ask you for it.`,
      ),
    ]
      .filter(Boolean)
      .join("\n"),
  });

  const text = renderTextLayout({
    brand,
    lines: [
      greeting(data.name),
      "",
      `We received a request to reset the password on your ${brand.businessName} account.`,
      "",
      "Choose a new password:",
      data.resetUrl,
      "",
      ...(data.requestedFromIp ? [`The request came from ${data.requestedFromIp}.`] : []),
      `The link expires ${inMinutes(expiry)} and can be used once.`,
      "If you did not request this, no action is needed — your password has not changed.",
      `Nobody at ${brand.businessName} will ever ask you for your password.`,
    ],
  });

  return { subject, html, text };
}

/* -------------------------------------------------------------------------- */

export function renderSecurityNotice(brand: EmailBrand, data: SecurityNoticeData): RenderedEmail {
  const subject = `Security alert: ${data.headline}`;

  const rows = [
    { label: "When", value: formatInstantUtc(data.occurredAt) },
    ...(data.deviceLabel ? [{ label: "Device", value: data.deviceLabel }] : []),
    ...(data.ipAddress ? [{ label: "IP address", value: data.ipAddress }] : []),
  ];

  const html = renderLayout({
    brand,
    preheader: data.headline,
    bodyHtml: [
      heading(data.headline),
      paragraph(esc(greeting(data.name))),
      paragraph(esc(data.detail)),
      detailTable(rows),
      data.actionUrl ? button(data.actionLabel ?? "Review account security", data.actionUrl) : "",
      data.actionUrl ? fallbackLink(data.actionUrl) : "",
      finePrint(
        "If this was you, nothing further is needed. If it was not, change your password immediately and sign out the devices you do not recognise.",
      ),
    ]
      .filter(Boolean)
      .join("\n"),
    footerNote: "You receive security notices because they protect your account. They cannot be turned off.",
  });

  const text = renderTextLayout({
    brand,
    lines: [
      greeting(data.name),
      "",
      data.headline,
      "",
      data.detail,
      "",
      ...rows.map((row) => `${row.label}: ${row.value}`),
      ...(data.actionUrl ? ["", `${data.actionLabel ?? "Review account security"}:`, data.actionUrl] : []),
      "",
      "If this was you, nothing further is needed.",
      "If it was not, change your password immediately and sign out the devices you do not recognise.",
    ],
    footerNote: "You receive security notices because they protect your account. They cannot be turned off.",
  });

  return { subject, html, text };
}
