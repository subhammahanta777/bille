/**
 * Route-level loading state. Blocks of {colors.canvas-parchment} standing in for
 * the header and the first rows of content — no spinner, no shadow, no motion
 * beyond the pulse.
 */
export default function Loading() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading</span>

      <div className="mb-lg">
        <div className="h-[40px] w-[260px] rounded-sm bg-canvas-parchment" />
        <div className="mt-sm h-[24px] w-[380px] max-w-full rounded-sm bg-canvas-parchment" />
      </div>

      <div className="grid grid-cols-1 gap-lg sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="h-[104px] rounded-lg border border-hairline bg-canvas-parchment" />
        ))}
      </div>

      <div className="mt-xl rounded-lg border border-hairline">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div
            key={index}
            className="flex items-center gap-md border-b border-hairline px-sm py-[14px] last:border-b-0"
          >
            <div className="h-[17px] w-[22%] rounded-sm bg-canvas-parchment" />
            <div className="h-[17px] w-[30%] rounded-sm bg-canvas-parchment" />
            <div className="h-[17px] w-[14%] rounded-sm bg-canvas-parchment" />
            <div className="ml-auto h-[17px] w-[12%] rounded-sm bg-canvas-parchment" />
          </div>
        ))}
      </div>
    </div>
  );
}
