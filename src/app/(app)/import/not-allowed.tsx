import { ButtonLink, EmptyState } from "@/components/ui";

/**
 * The importer touches every client, every issued document and the
 * account-wide numbering sequence in one pass, so it is gated on the owner
 * role rather than a single permission (see `@/lib/migration/actions`). This
 * renders the reason instead of letting the guard fall through to the error
 * boundary, which in production would just say "something went wrong".
 */
export function NotAllowed() {
  return (
    <EmptyState
      title="Owner access required"
      description="Migrating historical clients and documents changes account-wide numbering, so only the owner account can run it."
      action={
        <ButtonLink href="/dashboard" variant="secondary">
          Back to dashboard
        </ButtonLink>
      }
    />
  );
}
