import { describe, expect, it } from "vitest";

import {
  addressLinesFrom,
  formatAddress,
  isSystemEmailTemplate,
  parseAddress,
  redactSmtp,
  resolveEmailConfig,
  resolveSystemEmailConfig,
  secureDefaultForPort,
  shouldUseMailbox,
  type SettingsEmailFields,
} from "./config";
import { isSmtpConfigured } from "./types";

const NO_SETTINGS: SettingsEmailFields = {
  businessName: null,
  senderName: null,
  senderEmail: null,
  replyToEmail: null,
  bccEmail: null,
  contactEmail: null,
  website: null,
  addressLine1: null,
  addressLine2: null,
  city: null,
  region: null,
  postalCode: null,
  country: null,
  defaultLocale: null,
};

describe("resolveEmailConfig", () => {
  it("with nothing configured at all: no SMTP, no sender, both reasons named in problems", () => {
    const config = resolveEmailConfig({ stored: null, env: {}, settings: null });

    expect(config.smtp).toBeNull();
    expect(isSmtpConfigured(config)).toBe(false);
    expect(config.problems.some((p) => /no smtp server/i.test(p))).toBe(true);
    expect(config.problems.some((p) => /no sender address/i.test(p))).toBe(true);
  });

  it("a stored credential set alone is enough to be usable, given a from address", () => {
    const config = resolveEmailConfig({
      stored: {
        host: "smtp.stored.test",
        port: 587,
        secure: false,
        username: "user",
        password: "secret",
        allowInvalidCertificate: false,
        updatedAt: new Date().toISOString(),
      },
      env: {},
      settings: { ...NO_SETTINGS, senderEmail: "billing@example.test" },
    });

    expect(config.smtp?.host).toBe("smtp.stored.test");
    expect(config.sources.smtp).toBe("stored");
    expect(config.from.address).toBe("billing@example.test");
    expect(isSmtpConfigured(config)).toBe(true);
  });

  it("the environment always wins over a stored credential set — an operator secret is never silently blended with a form", () => {
    const config = resolveEmailConfig({
      stored: {
        host: "smtp.stored.test",
        port: 587,
        secure: false,
        username: "stored-user",
        password: "stored-pass",
        allowInvalidCertificate: false,
        updatedAt: new Date().toISOString(),
      },
      env: { SMTP_HOST: "smtp.env.test", SMTP_PORT: "465" },
      settings: NO_SETTINGS,
    });

    expect(config.smtp?.host).toBe("smtp.env.test");
    expect(config.smtp?.port).toBe(465);
    expect(config.smtp?.username).toBe(""); // env is all-or-nothing per credential set
    expect(config.sources.smtp).toBe("environment");
  });

  it("From: MAIL_FROM beats the settings sender email, which beats the business contact email", () => {
    const settings: SettingsEmailFields = {
      ...NO_SETTINGS,
      senderEmail: "sender@example.test",
      contactEmail: "contact@example.test",
    };

    const contactOnly = resolveEmailConfig({
      stored: null,
      env: {},
      settings: { ...NO_SETTINGS, contactEmail: "contact@example.test" },
    });
    expect(contactOnly.from.address).toBe("contact@example.test");
    expect(contactOnly.sources.from).toBe("settings");

    const senderBeatsContact = resolveEmailConfig({ stored: null, env: {}, settings });
    expect(senderBeatsContact.from.address).toBe("sender@example.test");

    const envBeatsSender = resolveEmailConfig({
      stored: null,
      env: { MAIL_FROM: "Env Name <env@example.test>" },
      settings,
    });
    expect(envBeatsSender.from.address).toBe("env@example.test");
    expect(envBeatsSender.from.name).toBe("Env Name");
    expect(envBeatsSender.sources.from).toBe("environment");
  });

  it("an invalid BCC address is dropped and reported rather than used", () => {
    const config = resolveEmailConfig({
      stored: null,
      env: {},
      settings: { ...NO_SETTINGS, senderEmail: "a@b.test", bccEmail: "not-an-email" },
    });
    expect(config.bcc).toBeNull();
    expect(config.problems.some((p) => /bcc/i.test(p))).toBe(true);
  });

  it("username set with no password is a problem even though the host is present", () => {
    const config = resolveEmailConfig({
      stored: {
        host: "smtp.test",
        port: 587,
        secure: false,
        username: "user",
        password: "",
        allowInvalidCertificate: false,
        updatedAt: new Date().toISOString(),
      },
      env: {},
      settings: { ...NO_SETTINGS, senderEmail: "a@b.test" },
    });
    expect(config.problems.some((p) => /password/i.test(p))).toBe(true);
    expect(isSmtpConfigured(config)).toBe(false);
  });
});

describe("shouldUseMailbox — the rule that keeps development from reaching a real address", () => {
  const fullyConfigured = resolveEmailConfig({
    stored: {
      host: "smtp.real.test",
      port: 587,
      secure: false,
      username: "user",
      password: "pass",
      allowInvalidCertificate: false,
      updatedAt: new Date().toISOString(),
    },
    env: {},
    settings: { ...NO_SETTINGS, senderEmail: "billing@example.test" },
  });
  const unconfigured = resolveEmailConfig({ stored: null, env: {}, settings: null });

  it("development always uses the mailbox, even with SMTP fully configured", () => {
    expect(shouldUseMailbox("development", fullyConfigured)).toBe(true);
  });

  it("test always uses the mailbox, even with SMTP fully configured", () => {
    expect(shouldUseMailbox("test", fullyConfigured)).toBe(true);
  });

  it("production with nothing configured still uses the mailbox rather than failing silently", () => {
    expect(shouldUseMailbox("production", unconfigured)).toBe(true);
  });

  it("only production with SMTP fully configured is a real send", () => {
    expect(shouldUseMailbox("production", fullyConfigured)).toBe(false);
  });
});

describe("isSystemEmailTemplate", () => {
  it("the 4 account-lifecycle kinds are system; the 2 business-sends-its-own-mail kinds are not", () => {
    expect(isSystemEmailTemplate("verification")).toBe(true);
    expect(isSystemEmailTemplate("invitation")).toBe(true);
    expect(isSystemEmailTemplate("password_reset")).toBe(true);
    expect(isSystemEmailTemplate("security_notice")).toBe(true);
    expect(isSystemEmailTemplate("document_delivery")).toBe(false);
    expect(isSystemEmailTemplate("payment_reminder")).toBe(false);
  });
});

describe("resolveSystemEmailConfig — the platform's own transport, never a per-business one", () => {
  it("with nothing set: no SMTP, no sender, both reasons named in problems", () => {
    const config = resolveSystemEmailConfig({});
    expect(config.smtp).toBeNull();
    expect(isSmtpConfigured(config)).toBe(false);
    expect(config.problems.some((p) => /SYSTEM_SMTP_HOST/.test(p))).toBe(true);
    expect(config.problems.some((p) => /SYSTEM_MAIL_FROM_ADDRESS/.test(p))).toBe(true);
  });

  it("a fully set SYSTEM_* env resolves a usable config, defaulting secure from the port", () => {
    const config = resolveSystemEmailConfig({
      SYSTEM_SMTP_HOST: "smtp.titan.email",
      SYSTEM_SMTP_PORT: "465",
      SYSTEM_SMTP_USERNAME: "info@finvoyce.com",
      SYSTEM_SMTP_PASSWORD: "secret",
      SYSTEM_MAIL_FROM_NAME: "Finvoyce",
      SYSTEM_MAIL_FROM_ADDRESS: "info@finvoyce.com",
    });
    expect(isSmtpConfigured(config)).toBe(true);
    expect(config.smtp).toEqual({
      host: "smtp.titan.email",
      port: 465,
      secure: true,
      username: "info@finvoyce.com",
      password: "secret",
      allowInvalidCertificate: false,
    });
    expect(config.from).toEqual({ name: "Finvoyce", address: "info@finvoyce.com" });
    expect(config.sources.smtp).toBe("environment");
    expect(config.sources.from).toBe("environment");
  });

  it("never reads anything from `stored`/`settings` — it takes no such input at all", () => {
    // Type-level guarantee as much as a runtime one: `ResolveSystemInput`
    // (unlike `ResolveInput`) has no `stored` or `settings` field, so a
    // per-business SMTP row or settings row cannot leak into this path.
    const config = resolveSystemEmailConfig({ SYSTEM_SMTP_HOST: "smtp.titan.email" });
    expect(config.smtp?.host).toBe("smtp.titan.email");
  });

  it("a username with no password is still a problem", () => {
    const config = resolveSystemEmailConfig({
      SYSTEM_SMTP_HOST: "smtp.titan.email",
      SYSTEM_SMTP_USERNAME: "info@finvoyce.com",
      SYSTEM_MAIL_FROM_ADDRESS: "info@finvoyce.com",
    });
    expect(config.problems.some((p) => /SYSTEM_SMTP_PASSWORD/.test(p))).toBe(true);
    expect(isSmtpConfigured(config)).toBe(false);
  });
});

describe("secureDefaultForPort", () => {
  it("465 is implicit TLS; 587 and 25 are not", () => {
    expect(secureDefaultForPort(465)).toBe(true);
    expect(secureDefaultForPort(587)).toBe(false);
    expect(secureDefaultForPort(25)).toBe(false);
  });
});

describe("parseAddress / formatAddress", () => {
  it("round-trips a display name through 'Name <addr>'", () => {
    const parsed = parseAddress('"Alex Rowe" <alex@example.test>');
    expect(parsed).toEqual({ name: "Alex Rowe", address: "alex@example.test" });
    expect(formatAddress(parsed!)).toBe("Alex Rowe <alex@example.test>");
  });

  it("a bare address has no name and formats back to itself", () => {
    const parsed = parseAddress("alex@example.test");
    expect(parsed).toEqual({ address: "alex@example.test" });
    expect(formatAddress(parsed!)).toBe("alex@example.test");
  });

  it("rejects garbage", () => {
    expect(parseAddress("not an email")).toBeNull();
    expect(parseAddress("<not-an-email>")).toBeNull();
  });
});

describe("addressLinesFrom", () => {
  it("drops blank lines and joins the city/region/postcode line", () => {
    const lines = addressLinesFrom({
      ...NO_SETTINGS,
      addressLine1: "221B Baker Street",
      addressLine2: "",
      city: "London",
      region: "",
      postalCode: "NW1 6XE",
      country: "United Kingdom",
    });
    expect(lines).toEqual(["221B Baker Street", "London NW1 6XE", "United Kingdom"]);
  });

  it("returns an empty array, not a bunch of blank lines, when nothing is set", () => {
    expect(addressLinesFrom(NO_SETTINGS)).toEqual([]);
    expect(addressLinesFrom(null)).toEqual([]);
  });
});

describe("redactSmtp", () => {
  it("never exposes the password, only whether one is set", () => {
    const redacted = redactSmtp({
      host: "smtp.test",
      port: 587,
      secure: false,
      username: "user",
      password: "super-secret",
      allowInvalidCertificate: false,
    });
    expect(redacted?.hasPassword).toBe(true);
    expect(JSON.stringify(redacted)).not.toContain("super-secret");
  });

  it("null in, null out", () => {
    expect(redactSmtp(null)).toBeNull();
  });
});
