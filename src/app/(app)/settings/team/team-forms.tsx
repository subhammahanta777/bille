"use client";

import * as React from "react";
import { useActionState, useTransition } from "react";

import {
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  Input,
  Select,
  Textarea,
  TextButton,
} from "@/components/ui";
import { createInvitationAction } from "@/lib/invitations/actions";
import { emptyAccountFormState } from "@/lib/accounts/schema";
import {
  changeOwnPasswordAction,
  removeMemberAction,
  resetMemberPasswordAction,
  signOutMemberEverywhereAction,
  updateMemberAction,
} from "@/lib/team/actions";
import { OVERRIDE_FIELDS, emptyTeamFormState, type TeamFormState } from "@/lib/team/schema";
import { revokeSessionAction } from "@/lib/auth/actions";
import type { UserPermissions, UserRole } from "@/db/schema";

/**
 * Team management interface (§3).
 *
 * Everything here is owner-only and every action re-checks `manage_team` (or, in
 * the case of the password form, that you are changing your own credential)
 * before it writes. The forms are the design-system primitives throughout —
 * validation renders as the ink-weight escalation `Field` defines, not as
 * colour, because the system has no semantic red.
 */

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "owner", label: "Owner — everything, including this page" },
  { value: "team_member", label: "Team member — configurable" },
  { value: "accountant", label: "Accountant — read and export only" },
];

function Banner({ state }: { state: TeamFormState }) {
  if (!state.message) return null;
  return (
    <p
      role="alert"
      className={`rounded-sm border px-sm py-xs text-caption-strong text-ink ${
        state.status === "error" ? "border-ink" : "border-hairline"
      } bg-canvas-parchment`}
    >
      {state.status === "error" ? <span aria-hidden="true">! </span> : null}
      {state.message}
    </p>
  );
}

export function InviteMemberForm() {
  const [state, action, pending] = useActionState(createInvitationAction, emptyAccountFormState);
  const errors = state.fieldErrors ?? {};
  const [open, setOpen] = React.useState(false);

  return (
    <Card>
      <CardHeader
        title="Invite someone"
        description="Send a single-use invitation. They choose their own password and arrive verified."
        action={
          <TextButton onClick={() => setOpen((value) => !value)}>
            {open ? "Close" : "Invite a person"}
          </TextButton>
        }
      />

      {open ? (
        <form action={action} className="mt-md flex flex-col gap-md">
          <Banner state={state} />

          <fieldset disabled={pending} className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <Input name="name" label="Name" required defaultValue="" error={errors.name} />
            <Input
              name="email"
              type="email"
              label="Email"
              required
              autoComplete="off"
              defaultValue=""
              error={errors.email}
            />
            <Select
              name="role"
              label="Role"
              defaultValue="team_member"
              options={ROLE_OPTIONS.filter((option) => option.value !== "owner")}
            />
            <Textarea
              name="message"
              label="Personal message"
              rows={3}
              containerClassName="sm:col-span-2"
              error={errors.message}
            />
          </fieldset>

          <div>
            <Button type="submit" size="compact" disabled={pending}>
              {pending ? "Sending…" : "Send invitation"}
            </Button>
          </div>

          <p className="text-caption text-ink-muted-48">
            The link expires and can be used once. Opening it proves control of the invited address,
            so the new account does not need a second verification email.
          </p>
        </form>
      ) : null}
    </Card>
  );
}

export interface MemberRowProps {
  member: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    permissions: UserPermissions | null;
    isActive: boolean;
    activeSessions: number;
  };
  isSelf: boolean;
}

export function MemberEditor({ member, isSelf }: MemberRowProps) {
  const [state, action, pending] = useActionState(updateMemberAction, emptyTeamFormState);
  const [role, setRole] = React.useState<UserRole>(member.role);
  const [expanded, setExpanded] = React.useState(false);

  return (
    <div className="border-b border-hairline py-md last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-sm">
        <div className="min-w-0">
          <p className="text-body text-ink">
            {member.name}
            {isSelf ? <span className="ml-xs text-caption text-ink-muted-48">(you)</span> : null}
          </p>
          <p className="text-caption text-ink-muted-80">{member.email}</p>
        </div>

        <div className="flex flex-wrap items-center gap-sm">
          <Badge tone={member.isActive ? "neutral" : "quiet"}>
            {member.isActive ? "Active" : "Deactivated"}
          </Badge>
          <Badge tone="strong">{ROLE_LABEL[member.role]}</Badge>
          <span className="text-caption text-ink-muted-48">
            {member.activeSessions === 1 ? "1 device" : `${member.activeSessions} devices`}
          </span>
          <TextButton className="text-caption" onClick={() => setExpanded((value) => !value)}>
            {expanded ? "Close" : "Manage"}
          </TextButton>
        </div>
      </div>

      {expanded ? (
        <div className="mt-md flex flex-col gap-md">
          <form action={action} className="flex flex-col gap-md">
            <input type="hidden" name="userId" value={member.id} />
            <Banner state={state} />

            <fieldset disabled={pending} className="flex flex-col gap-md">
              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                <Input name="name" label="Name" defaultValue={member.name} />
                <Select
                  name="role"
                  label="Role"
                  value={role}
                  onChange={(event) => setRole(event.target.value as UserRole)}
                  options={ROLE_OPTIONS}
                  disabled={isSelf}
                  hint={isSelf ? "You cannot change your own role." : undefined}
                />
              </div>

              <Checkbox
                name="isActive"
                label="Account is active"
                defaultChecked={member.isActive}
                disabled={isSelf}
                hint={
                  isSelf
                    ? "You cannot deactivate your own account."
                    : "Deactivating signs them out everywhere and denies every permission."
                }
              />

              {role === "team_member" ? (
                <div className="rounded-lg border border-hairline p-md">
                  <p className="text-caption-strong text-ink">What this team member may do</p>
                  <p className="mt-xxs text-caption text-ink-muted-48">
                    Team, tax and payment settings are the owner&rsquo;s alone and are not listed
                    here — the permission engine will not grant them to a team member however this
                    form is submitted.
                  </p>
                  <div className="mt-sm grid grid-cols-1 gap-xs sm:grid-cols-2">
                    {OVERRIDE_FIELDS.map((field) => (
                      <Checkbox
                        key={field.key}
                        name={`permission.${field.key}`}
                        label={field.label}
                        hint={field.description}
                        defaultChecked={member.permissions?.[field.key] ?? defaultFor(field.key)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </fieldset>

            <div>
              <Button type="submit" size="compact" disabled={pending}>
                {pending ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </form>

          <ResetPasswordForm userId={member.id} email={member.email} />

          <MemberDangerZone userId={member.id} isSelf={isSelf} sessions={member.activeSessions} />
        </div>
      ) : null}
    </div>
  );
}

const ROLE_LABEL: Record<UserRole, string> = {
  owner: "Owner",
  team_member: "Team member",
  accountant: "Accountant",
};

/**
 * The base grants a team member has before any override, mirroring
 * `ROLE_MATRIX.team_member` in `src/lib/auth/permissions.ts`. Shown as the
 * starting position of each switch so an owner opening the panel sees what is
 * already true rather than a row of unchecked boxes that mean "unchanged".
 */
function defaultFor(key: keyof UserPermissions): boolean {
  switch (key) {
    case "documentsDelete":
    case "paymentsManage":
    case "exportsRun":
    case "settingsManage":
    case "themesManage":
      return false;
    default:
      return true;
  }
}

function ResetPasswordForm({ userId, email }: { userId: string; email: string }) {
  const [state, action, pending] = useActionState(resetMemberPasswordAction, emptyTeamFormState);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="flex flex-col gap-sm rounded-lg border border-hairline p-md">
      <input type="hidden" name="userId" value={userId} />
      <p className="text-caption-strong text-ink">Reset the password for {email}</p>
      <Banner state={state} />
      <fieldset disabled={pending} className="flex flex-wrap items-end gap-sm">
        <Input
          name="newPassword"
          type="password"
          label="New password"
          autoComplete="new-password"
          error={errors.newPassword}
          containerClassName="min-w-[260px]"
        />
        <Button type="submit" size="compact" variant="secondary" disabled={pending}>
          {pending ? "Resetting…" : "Reset password"}
        </Button>
      </fieldset>
      <p className="text-caption text-ink-muted-48">
        Resetting signs them out of every device. Pass the new password on directly.
      </p>
    </form>
  );
}

function MemberDangerZone({
  userId,
  isSelf,
  sessions,
}: {
  userId: string;
  isSelf: boolean;
  sessions: number;
}) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const run = (task: () => Promise<unknown>) => {
    setMessage(null);
    startTransition(async () => {
      try {
        await task();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "That did not work.");
      }
    });
  };

  return (
    <div className="flex flex-col gap-xs">
      <div className="flex flex-wrap items-center gap-sm">
        {sessions > 0 ? (
          <TextButton
            className="text-caption"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const removed = await signOutMemberEverywhereAction(userId);
                setMessage(
                  removed === 1 ? "Signed out of 1 device." : `Signed out of ${removed} devices.`,
                );
              })
            }
          >
            Sign out of every device
          </TextButton>
        ) : null}

        {!isSelf ? (
          confirming ? (
            <span className="flex items-center gap-sm">
              <Button
                size="compact"
                variant="darkUtility"
                disabled={pending}
                onClick={() => run(() => removeMemberAction(userId))}
              >
                Delete this account
              </Button>
              <TextButton className="text-caption" onClick={() => setConfirming(false)}>
                Keep it
              </TextButton>
            </span>
          ) : (
            <TextButton className="text-caption" onClick={() => setConfirming(true)}>
              Remove from the team
            </TextButton>
          )
        ) : null}
      </div>

      {message ? (
        <p aria-live="polite" className="text-caption text-ink-muted-80">
          {message}
        </p>
      ) : null}
    </div>
  );
}

/** Change your own password. Available to every signed-in user. */
export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changeOwnPasswordAction, emptyTeamFormState);
  const errors = state.fieldErrors ?? {};

  return (
    <Card>
      <CardHeader
        title="Your password"
        description="Changing it signs every other device out."
      />
      <form action={action} className="mt-md flex flex-col gap-md">
        <Banner state={state} />

        <fieldset disabled={pending} className="grid grid-cols-1 gap-md sm:grid-cols-3">
          <Input
            name="currentPassword"
            type="password"
            label="Current password"
            autoComplete="current-password"
            required
            error={errors.currentPassword}
          />
          <Input
            name="newPassword"
            type="password"
            label="New password"
            autoComplete="new-password"
            required
            error={errors.newPassword}
            hint="At least 12 characters."
          />
          <Input
            name="confirmPassword"
            type="password"
            label="Confirm new password"
            autoComplete="new-password"
            required
            error={errors.confirmPassword}
          />
        </fieldset>

        <div>
          <Button type="submit" size="compact" disabled={pending}>
            {pending ? "Changing…" : "Change password"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Revoke one session from the device list. */
export function RevokeSessionButton({ sessionId, isCurrent }: { sessionId: string; isCurrent: boolean }) {
  const [pending, startTransition] = useTransition();

  return (
    <TextButton
      className="text-caption"
      disabled={pending}
      onClick={() => startTransition(async () => revokeSessionAction(sessionId))}
    >
      {pending ? "Signing out…" : isCurrent ? "Sign out this device" : "Sign out"}
    </TextButton>
  );
}
