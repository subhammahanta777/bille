/**
 * Loading state for every product surface.
 *
 * A skeleton of the catalogue table rather than a spinner: the shape of what is
 * arriving is more informative than the fact that something is. Blocks are
 * {colors.canvas-parchment} inside the same {rounded.lg} hairline frame the real
 * table uses, so nothing shifts when the data lands. No shadow, and no motion
 * beyond the pulse.
 */
export default function Loading() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading the catalogue</span>

      <div className="mb-lg flex items-end justify-between gap-md">
        <div>
          <div className="h-[40px] w-[300px] max-w-full rounded-sm bg-canvas-parchment" />
          <div className="mt-sm h-[22px] w-[420px] max-w-full rounded-sm bg-canvas-parchment" />
        </div>
        <div className="h-[44px] w-[128px] shrink-0 rounded-pill bg-canvas-parchment" />
      </div>

      <div className="mb-md flex items-center justify-between gap-sm border-b border-hairline pb-md">
        <div className="h-[44px] w-[320px] max-w-full rounded-pill bg-canvas-parchment" />
        <div className="hidden items-center gap-xs md:flex">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-[26px] w-[72px] rounded-pill bg-canvas-parchment" />
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-hairline">
        {[0, 1, 2, 3, 4, 5, 6].map((index) => (
          <div
            key={index}
            className="flex items-center gap-md border-b border-hairline px-sm py-[14px] last:border-b-0"
          >
            <div className="h-[17px] w-[26%] rounded-sm bg-canvas-parchment" />
            <div className="h-[17px] w-[10%] rounded-sm bg-canvas-parchment" />
            <div className="h-[17px] w-[12%] rounded-sm bg-canvas-parchment" />
            <div className="h-[17px] w-[8%] rounded-sm bg-canvas-parchment" />
            <div className="ml-auto h-[17px] w-[18%] rounded-sm bg-canvas-parchment" />
          </div>
        ))}
      </div>
    </div>
  );
}
