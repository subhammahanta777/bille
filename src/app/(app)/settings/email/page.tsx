import type { Metadata } from "next";

import { Card, CardHeader, PageHeader, TextLink } from "@/components/ui";
import { currentUserCan, requireUser } from "@/lib/auth";
import { readStoredSmtpConfig } from "@/lib/email/credential-store";
import { getSettings } from "@/lib/settings/queries";
import { resolveConfig } from "@/lib/email/send";
import { TEMPLATE_CHOICES } from "@/lib/email/templates";
import { env } from "@/env";

import { SenderIdentityForm, SmtpForm, TestEmailForm } from "./email-forms";

export const metadata: Metadata = {
  title: "Email settings",
  description: "Configure the SMTP server, sender identity, and send a real test email.",
};

export const dynamic = "force-dynamic";

function value(input: string | null | undefined): string {
  return input ?? "";
}

/**
 * `/settings/email` — the SMTP transport, sender identity, and a live test
 * send. This screen is read by any signed-in user (so a team member can at
 * least see whether mail is working); only the owner's `manage_settings` grant
 * can change anything, matching every other settings domain.
 */
export default async function EmailSettingsPage() {
  const user = await requireUser();

  const [settings, stored, config, canManage] = await Promise.all([
    getSettings(),
    readStoredSmtpConfig(user.businessId),
    resolveConfig(user.businessId),
    currentUserCan("manage_settings"),
  ]);

  const lockedByEnv = config.sources.smtp === "environment";
  const isDev = process.env.NODE_ENV !== "production";
  const hasPlatformDelivery = !isDev && Boolean(env.RESEND_API_KEY);

  return (
    <>
      <PageHeader
        title="Email delivery"
        subtitle="Configure mail sent by this business to clients. Finvoyce account emails use the platform delivery service."
      />

      <div className="mb-lg">
        <TextLink href="/settings">← Back to settings</TextLink>
      </div>

      <div className="flex flex-col gap-lg">
        <Card tone={config.problems.length > 0 && !isDev && !hasPlatformDelivery ? "parchment" : "canvas"}>
          <CardHeader title="Status" />
          <div className="mt-md flex flex-col gap-xs">
            {isDev ? (
              <p className="text-body text-ink">
                Development mode — every message is written to the <code>.mail/</code> directory
                instead of being sent, whether or not SMTP below is configured.
              </p>
            ) : hasPlatformDelivery ? (
              <p className="text-body text-ink">
                Finvoyce HTTPS delivery is active. Client documents and reminders can be transmitted
                even when this business has no separate SMTP server.
              </p>
            ) : config.problems.length === 0 ? (
              <p className="text-body text-ink">
                SMTP is configured. Mail sends for real from{" "}
                <strong>{config.from.address || "—"}</strong>.
              </p>
            ) : (
              <ul className="list-disc pl-lg text-body text-ink">
                {config.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}
            <p className="text-caption text-ink-muted-48">
              Verification, invitation, and password-reset emails are delivered separately by
              Finvoyce and do not depend on the business SMTP status above. Signed in as {user.email} ({user.role}).
            </p>
          </div>
        </Card>

        <SmtpForm
          canEdit={canManage}
          lockedByEnv={lockedByEnv}
          values={{
            host: value(stored?.host),
            port: stored?.port ? String(stored.port) : "587",
            secure: stored?.secure ?? false,
            username: value(stored?.username),
            allowInvalidCertificate: stored?.allowInvalidCertificate ?? false,
          }}
          hasStoredPassword={Boolean(stored?.password)}
        />

        <SenderIdentityForm
          canEdit={canManage}
          values={{
            senderName: value(settings?.senderName),
            senderEmail: value(settings?.senderEmail),
            replyToEmail: value(settings?.replyToEmail),
            bccEmail: value(settings?.bccEmail),
          }}
        />

        <TestEmailForm canEdit={canManage} templates={TEMPLATE_CHOICES} defaultTo={user.email} />
      </div>
    </>
  );
}
