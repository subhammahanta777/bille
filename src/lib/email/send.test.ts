import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `sendEmail()`'s config-resolution branch: the 4 "system" kinds
 * (verification/invitation/password_reset/security_notice) must always
 * resolve their transport from `SYSTEM_*` env vars, never from a business's
 * own `smtp_credentials` row or `settings`; `document_delivery` and
 * `payment_reminder` must keep resolving per-business, unchanged.
 *
 * Every I/O boundary `send.ts` touches is mocked so this runs with no
 * Postgres/Redis/SMTP server in sight, same discipline as
 * `templates/index.test.ts`.
 */

const readStoredSmtpConfig = vi.fn();
const readSettingsRow = vi.fn();
const deliverViaSmtp = vi.fn();
const deliverViaResend = vi.fn();
const recordAudit = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", () => ({ db: new Proxy({}, { get: () => { throw new Error("db reached in send.test.ts"); } }) }));
vi.mock("./credential-store", () => ({ readStoredSmtpConfig: (...args: unknown[]) => readStoredSmtpConfig(...args) }));
vi.mock("./settings-read", () => ({ readSettingsRow: (...args: unknown[]) => readSettingsRow(...args) }));
vi.mock("./transport", () => ({ deliverViaSmtp: (...args: unknown[]) => deliverViaSmtp(...args) }));
vi.mock("./resend", () => ({ deliverViaResend: (...args: unknown[]) => deliverViaResend(...args) }));
vi.mock("@/lib/audit/log", () => ({ record: (...args: unknown[]) => recordAudit(...args) }));

const ORIGINAL_ENV = { ...process.env };

async function freshSend() {
  vi.resetModules();
  return import("./send");
}

describe("sendEmail — system vs per-business config resolution", () => {
  beforeEach(() => {
    process.env = {
      ...ORIGINAL_ENV,
      NODE_ENV: "production",
      // @/env validates these at import time even though this suite mocks
      // every module that would actually use a real connection.
      DATABASE_URL: ORIGINAL_ENV.DATABASE_URL ?? "postgresql://user:pass@localhost:5432/test",
      REDIS_URL: ORIGINAL_ENV.REDIS_URL ?? "redis://localhost:6379",
    };
    // A business SMTP config that IS fully usable — proves the system kinds
    // ignore it rather than merely falling back to it when absent.
    readStoredSmtpConfig.mockResolvedValue({
      host: "business.smtp.test",
      port: 587,
      secure: false,
      username: "business-user",
      password: "business-pass",
      allowInvalidCertificate: false,
      updatedAt: new Date().toISOString(),
    });
    readSettingsRow.mockResolvedValue({
      businessName: "Acme Ltd",
      senderName: null,
      senderEmail: "business@example.test",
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
    });
    deliverViaSmtp.mockResolvedValue({ ok: true, info: { messageId: "<test@local>" } });
    deliverViaResend.mockResolvedValue({ ok: true, id: "re_test" });
    recordAudit.mockResolvedValue(undefined);

    process.env.SYSTEM_SMTP_HOST = "smtp.titan.email";
    process.env.SYSTEM_SMTP_PORT = "465";
    process.env.SYSTEM_SMTP_SECURE = "true";
    process.env.SYSTEM_SMTP_USERNAME = "info@finvoyce.com";
    process.env.SYSTEM_SMTP_PASSWORD = "system-pass";
    process.env.SYSTEM_MAIL_FROM_NAME = "Finvoyce";
    process.env.SYSTEM_MAIL_FROM_ADDRESS = "info@finvoyce.com";
    delete process.env.RESEND_API_KEY;
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.clearAllMocks();
  });

  it("a verification email sends via the system config, regardless of what the business has configured", async () => {
    const { sendEmail } = await freshSend();

    await sendEmail(
      "verification",
      "person@example.test",
      { verifyUrl: "https://app.example.test/verify/abc" },
      { businessId: "11111111-1111-1111-1111-111111111111" },
    );

    // Never touches the business's own stored SMTP credentials.
    expect(readStoredSmtpConfig).not.toHaveBeenCalled();
    expect(deliverViaSmtp).toHaveBeenCalledTimes(1);
    const [smtp, mail] = deliverViaSmtp.mock.calls[0];
    expect(smtp.host).toBe("smtp.titan.email");
    expect(smtp.port).toBe(465);
    expect(smtp.username).toBe("info@finvoyce.com");
    expect(mail.from).toContain("info@finvoyce.com");
    expect(mail.from).not.toContain("business@example.test");
  });

  it("a document_delivery email still resolves via the per-business path, unchanged", async () => {
    const { sendEmail } = await freshSend();

    await sendEmail(
      "document_delivery",
      "client@example.test",
      {
        documentTypeLabel: "Invoice",
        documentNumber: "INV-0001",
        clientName: "Client Co",
        issueDate: "2026-01-01",
        total: { amount: 1000, currency: "USD" },
        amountDue: { amount: 1000, currency: "USD" },
      },
      { businessId: "22222222-2222-2222-2222-222222222222" },
    );

    expect(readStoredSmtpConfig).toHaveBeenCalledWith("22222222-2222-2222-2222-222222222222");
    expect(deliverViaSmtp).toHaveBeenCalledTimes(1);
    const [smtp, mail] = deliverViaSmtp.mock.calls[0];
    expect(smtp.host).toBe("business.smtp.test");
    expect(mail.from).toContain("business@example.test");
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: "22222222-2222-2222-2222-222222222222",
        action: "sent",
      }),
    );
  });

  it("uses Resend in production even when the business has no SMTP server", async () => {
    process.env.RESEND_API_KEY = "re_key";
    readStoredSmtpConfig.mockResolvedValue(null);
    const { sendEmail } = await freshSend();

    const result = await sendEmail(
      "document_delivery",
      "client@example.test",
      {
        documentTypeLabel: "Invoice",
        documentNumber: "INV-0001",
        clientName: "Client Co",
        issueDate: "2026-01-01",
        total: { amount: 1000, currency: "USD" },
        amountDue: { amount: 1000, currency: "USD" },
      },
      { businessId: "22222222-2222-2222-2222-222222222222" },
    );

    expect(result.status).toBe("sent");
    expect(deliverViaSmtp).not.toHaveBeenCalled();
    expect(deliverViaResend).toHaveBeenCalledWith(
      "re_key",
      expect.objectContaining({
        from: "Finvoyce <info@finvoyce.com>",
        replyTo: "business@example.test",
      }),
    );
  });

  it("an incomplete system config in production throws instead of silently using the dev mailbox", async () => {
    delete process.env.SYSTEM_SMTP_HOST;
    const { sendEmail } = await freshSend();

    await expect(
      sendEmail(
        "password_reset",
        "person@example.test",
        { resetUrl: "https://app.example.test/reset/abc" },
        { businessId: "11111111-1111-1111-1111-111111111111" },
      ),
    ).rejects.toThrow(/system email/i);

    expect(deliverViaSmtp).not.toHaveBeenCalled();
  });
});
