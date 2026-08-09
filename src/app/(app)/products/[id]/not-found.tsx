import { ButtonLink, TextLink } from "@/components/ui";

/** Reached when the id in the URL does not name a catalogue entry. */
export default function ProductNotFound() {
  return (
    <div className="flex flex-col items-center rounded-lg border border-hairline bg-canvas-parchment px-lg py-xxl text-center">
      <p className="text-caption text-ink-muted-48">404</p>
      <h1 className="mt-xs font-display text-display-md text-ink">
        That catalogue item does not exist
      </h1>
      <p className="mt-xs max-w-[52ch] text-body text-ink-muted-80">
        It may have been deleted. Documents that already used it keep their own copy of the
        description, unit and price, so nothing issued has changed.
      </p>

      <div className="mt-lg flex items-center gap-sm">
        <ButtonLink href="/products">Back to the catalogue</ButtonLink>
        <TextLink href="/products/new">Add a new item</TextLink>
      </div>
    </div>
  );
}
