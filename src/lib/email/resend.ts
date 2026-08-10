import "server-only";

/**
 * Delivery over Resend's HTTPS API — the SMTP-free path for hosts that block
 * outbound SMTP ports (Render, most PaaS). Native `fetch`, no SDK.
 *
 * The `from` must be on a domain verified in the Resend account, and every
 * field here is already an address string / rendered body from `send.ts`.
 */
export interface ResendMail {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: Buffer; contentType?: string }[];
}

export type ResendResult = { ok: true; id: string } | { ok: false; error: string };

export async function deliverViaResend(apiKey: string, mail: ResendMail): Promise<ResendResult> {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: mail.from,
        to: mail.to,
        cc: mail.cc?.length ? mail.cc : undefined,
        bcc: mail.bcc?.length ? mail.bcc : undefined,
        reply_to: mail.replyTo,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        attachments: mail.attachments?.map((a) => ({
          filename: a.filename,
          content: a.content.toString("base64"),
          content_type: a.contentType,
        })),
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      return { ok: false, error: `Resend responded ${response.status}: ${body.slice(0, 300)}` };
    }

    const data = (await response.json()) as { id?: string };
    return { ok: true, id: data.id ?? "" };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
