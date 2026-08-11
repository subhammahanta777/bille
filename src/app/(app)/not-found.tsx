import { ButtonLink } from "@/components/ui/button";
import { TextLink } from "@/components/ui/text-link";

/** Route-level 404, styled as the same parchment panel as loading and error. */
export default function NotFound() {
  return (
    <div className="flex flex-col items-center rounded-lg border border-hairline bg-canvas-parchment px-lg py-xxl text-center">
      <p className="text-caption text-ink-muted-48">404</p>
      <h1 className="mt-xs font-display text-display-md text-ink">Page not found</h1>
      <p className="mt-xs max-w-[52ch] text-body text-ink-muted-80">
        That address does not exist in Finvoyce. It may have been a document that was deleted, or a
        link that was mistyped.
      </p>

      <div className="mt-lg flex items-center gap-sm">
        <ButtonLink href="/dashboard">Go to dashboard</ButtonLink>
        <TextLink href="/invoices">View invoices</TextLink>
      </div>
    </div>
  );
}
