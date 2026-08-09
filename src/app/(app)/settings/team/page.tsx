import type { Metadata } from "next";

import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  TBody,
  TCell,
  TH,
  THead,
  TRow,
  Table,
  TextLink,
} from "@/components/ui";
import { hasRole, listAllActiveSessions, requireUser } from "@/lib/auth";
import { formatInstant } from "@/lib/documents/types";
import { listTeamMembers } from "@/lib/team/queries";

import { ChangePasswordForm, InviteMemberForm, MemberEditor, RevokeSessionButton } from "./team-forms";

export const metadata: Metadata = {
  title: "Team",
  description: "Team members, roles, permissions and signed-in devices.",
};

export const dynamic = "force-dynamic";

/**
 * `/settings/team` — §3's team and device management.
 *
 * Owner-only. Every query and action behind it re-checks independently: a link
 * nobody can see is not a control, and this page is the reason `manage_team`
 * exists in the permission matrix at all.
 */
export default async function TeamPage() {
  const owner = await requireUser();

  /*
   * The role is checked here, and again inside every query and action this page
   * touches. The duplication is deliberate: `requireOwner()` alone would throw
   * into the error boundary, and in production Next replaces a server error's
   * message with a digest — so a team member would read "something went wrong"
   * instead of the reason. This renders the reason; `listTeamMembers()` and each
   * action still refuse independently, which is what actually protects the data.
   */
  if (!hasRole(owner, ["owner"])) {
    return (
      <>
        <PageHeader
          eyebrow={
            <TextLink href="/settings" className="text-caption">
              ← Settings
            </TextLink>
          }
          title="Team and devices"
        />
        <EmptyState
          title="Only the owner can manage the team"
          description="Adding people, assigning roles and signing devices out belong to the account owner. Ask them if you need a change made."
        />
      </>
    );
  }

  const [members, sessions] = await Promise.all([listTeamMembers(), listAllActiveSessions()]);

  const activeOwners = members.filter(
    (member) => member.role === "owner" && member.isActive,
  ).length;

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href="/settings" className="text-caption">
            ← Settings
          </TextLink>
        }
        title="Team and devices"
        subtitle="Who can sign in, what each of them may do, and where they are signed in from."
      />

      <div className="flex flex-col gap-lg">
        <InviteMemberForm />

        <Card>
          <CardHeader
            title="People"
            description={
              activeOwners === 1
                ? "One active owner. Promote a second before removing this one."
                : `${activeOwners} active owners.`
            }
          />
          <div className="mt-sm">
            {members.map((member) => (
              <MemberEditor
                key={member.id}
                member={{
                  id: member.id,
                  name: member.name,
                  email: member.email,
                  role: member.role,
                  permissions: member.permissions,
                  isActive: member.isActive,
                  activeSessions: member.activeSessions,
                }}
                isSelf={member.id === owner.id}
              />
            ))}
          </div>
        </Card>

        <ChangePasswordForm />

        <Card padding="none">
          <div className="px-lg pt-lg">
            <CardHeader
              title="Signed-in devices"
              description="Every live session across the business. Revoking one takes effect immediately."
            />
          </div>

          {sessions.length === 0 ? (
            <p className="px-lg pb-lg pt-md text-body text-ink-muted-80">
              No live sessions.
            </p>
          ) : (
            <Table containerClassName="mt-md rounded-lg">
              <THead>
                <TRow>
                  <TH>Person</TH>
                  <TH>Device</TH>
                  <TH nowrap>Address</TH>
                  <TH nowrap>Last used</TH>
                  <TH nowrap>Expires</TH>
                  <TH />
                </TRow>
              </THead>
              <TBody>
                {sessions.map((session) => (
                  <TRow key={session.id}>
                    <TCell rowHeader>
                      {session.userName}
                      <span className="mt-xxs block text-caption text-ink-muted-48">
                        {session.userEmail}
                      </span>
                    </TCell>
                    <TCell>
                      {session.device}
                      {session.isCurrent ? (
                        <span className="ml-xs">
                          <Badge tone="strong">This device</Badge>
                        </span>
                      ) : null}
                    </TCell>
                    <TCell nowrap>
                      {session.ipAddress ?? <span className="text-ink-muted-48">—</span>}
                    </TCell>
                    <TCell nowrap>{formatInstant(session.lastUsedAt)}</TCell>
                    <TCell nowrap>{formatInstant(session.expiresAt)}</TCell>
                    <TCell className="text-right">
                      <RevokeSessionButton sessionId={session.id} isCurrent={session.isCurrent} />
                    </TCell>
                  </TRow>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
