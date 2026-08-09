/**
 * Minimal class-name joiner.
 *
 * Deliberately dependency-free: this package may not add dependencies, so there
 * is no `clsx` and no `tailwind-merge`. The consequence worth knowing is that
 * conflicting Tailwind utilities are NOT de-duplicated — passing
 * `className="px-0"` to a component that already emits `px-lg` leaves both in
 * the class list and the winner is decided by stylesheet order, not by argument
 * order. Every primitive here therefore composes its own utilities so that a
 * single property is only ever emitted once, and callers are expected to use
 * the provided props (`variant`, `size`, `numeric`, …) rather than overriding
 * with a conflicting utility.
 */
export type ClassValue = string | number | null | undefined | false | ClassValue[];

export function cn(...inputs: ClassValue[]): string {
  const out: string[] = [];

  for (const input of inputs) {
    if (input === null || input === undefined || input === false || input === "") {
      continue;
    }
    if (Array.isArray(input)) {
      const nested = cn(...input);
      if (nested) out.push(nested);
      continue;
    }
    out.push(String(input));
  }

  return out.join(" ");
}
