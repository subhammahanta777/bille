/**
 * Loading state for `/expenses` and everything under it.
 *
 * The same language as the application-wide skeleton: blocks of
 * {colors.canvas-parchment} in the shape of the header, the filter bar and the
 * first rows of the table. No spinner and no shadow — the pulse is the only
 * motion the system allows itself here.
 */
export default function ExpensesLoading() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading expenses</span>

      <div className="mb-lg flex items-end justify-between gap-md">
        <div>
          <div className="h-[40px] w-[220px] rounded-sm bg-canvas-parchment" />
          <div className="mt-sm h-[20px] w-[300px] max-w-full rounded-sm bg-canvas-parchment" />
        </div>
        <div className="h-[44px] w-[170px] rounded-pill bg-canvas-parchment" />
      </div>

      <div className="rounded-lg border border-hairline bg-canvas-parchment p-md">
        <div className="grid grid-cols-1 gap-sm sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="h-[62px] rounded-sm bg-canvas" />
          ))}
        </div>
      </div>

      <div className="mt-lg rounded-lg border border-hairline">
        {[0, 1, 2, 3, 4, 5, 6].map((index) => (
          <div
            key={index}
            className="flex items-center gap-md border-b border-hairline px-sm py-[14px] last:border-b-0"
          >
            <div className="h-[17px] w-[10%] rounded-sm bg-canvas-parchment" />
            <div className="h-[17px] w-[26%] rounded-sm bg-canvas-parchment" />
            <div className="h-[17px] w-[14%] rounded-sm bg-canvas-parchment" />
            <div className="ml-auto h-[17px] w-[10%] rounded-sm bg-canvas-parchment" />
            <div className="h-[17px] w-[10%] rounded-sm bg-canvas-parchment" />
          </div>
        ))}
      </div>
    </div>
  );
}
