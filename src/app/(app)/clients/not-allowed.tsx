import { ButtonLink, EmptyState } from "@/components/ui";

/**
 * The "your role cannot do this" surface.
 *
 * `requirePermission` throwing into the error boundary is correct but not kind:
 * in production Next replaces a server error's message with a digest, so an
 * accountant opening `/clients/new` would see "something went wrong" rather than
 * the reason. These pages therefore check the permission themselves and render
 * this instead. The guard is still enforced — every Server Action behind the
 * form calls `requirePermission` regardless of what rendered.
 */
export function NotAllowed({
  title = "Not allowed",
  description,
}: {
  title?: string;
  description: string;
}) {
  return (
    <EmptyState
      title={title}
      description={description}
      action={
        <ButtonLink href="/clients" variant="secondary">
          Back to clients
        </ButtonLink>
      }
    />
  );
}
