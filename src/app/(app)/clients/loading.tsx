/**
 * Loading state for every client surface.
 *
 * Blocks of {colors.canvas-parchment} standing in for the header, the toolbar
 * and the first rows — no spinner, no shadow, no motion beyond the pulse, in
 * keeping with the route-level treatment the shell already uses.
 */
export default function ClientsLoading() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading clients</span>

      <div className="mb-lg flex flex-col gap-md md:flex-row md:items-end md:justify-between">
        <div>
          <div className="h-[40px] w-[220px] rounded-sm bg-canvas-parchment" />
          <div className="mt-sm h-[20px] w-[420px] max-w-full rounded-sm bg-canvas-parchment" />
        </div>
        <div className="flex gap-sm">
          <div className="h-[44px] w-[128px] rounded-pill bg-canvas-parchment" />
          <div className="h-[44px] w-[128px] rounded-pill bg-canvas-parchment" />
        </div>
      </div>

      <div className="mb-md flex flex-col gap-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="h-11 w-full max-w-[420px] rounded-pill bg-canvas-parchment" />
        <div className="flex gap-xs">
          {[0, 1, 2].map((chip) => (
            <div key={chip} className="h-[28px] w-[86px] rounded-pill bg-canvas-parchment" />
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-hairline">
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <div
            key={row}
            className="flex items-center gap-md border-b border-hairline px-sm py-[14px] last:border-b-0"
          >
            <div className="h-[17px] w-[24%] rounded-sm bg-canvas-parchment" />
            <div className="h-[17px] w-[18%] rounded-sm bg-canvas-parchment" />
            <div className="h-[17px] w-[26%] rounded-sm bg-canvas-parchment" />
            <div className="ml-auto h-[17px] w-[10%] rounded-sm bg-canvas-parchment" />
          </div>
        ))}
      </div>
    </div>
  );
}
