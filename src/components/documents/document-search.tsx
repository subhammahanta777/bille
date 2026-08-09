"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { SearchInput } from "@/components/ui";

/**
 * Search across a document list — {component.search-input}, the 44px pill.
 *
 * A real `GET` form first: with JavaScript off, pressing enter navigates to
 * `?q=…` and the server renders the filtered list. With JavaScript it also
 * searches as you type on a 250ms debounce, using `replace` so the back button
 * leaves the list rather than stepping back through every keystroke.
 */
export interface DocumentSearchProps {
  basePath: string;
  value: string;
  filter: string;
}

const DEBOUNCE_MS = 250;

export function DocumentSearch({ basePath, value, filter }: DocumentSearchProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [term, setTerm] = useState(value);
  const latest = useRef(value);

  useEffect(() => {
    if (value !== latest.current) {
      latest.current = value;
      setTerm(value);
    }
  }, [value]);

  useEffect(() => {
    if (term === latest.current) return;

    const timer = setTimeout(() => {
      latest.current = term;
      const params = new URLSearchParams();
      if (term.trim() !== "") params.set("q", term.trim());
      if (filter !== "all") params.set("filter", filter);
      const query = params.toString();

      startTransition(() => {
        router.replace(query === "" ? basePath : `${basePath}?${query}`, { scroll: false });
      });
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [term, filter, basePath, router]);

  return (
    <form action={basePath} method="get" className="w-full max-w-[420px]" role="search">
      {filter !== "all" ? <input type="hidden" name="filter" value={filter} /> : null}

      <SearchInput
        name="q"
        aria-label="Search documents"
        placeholder="Search number, reference or client"
        value={term}
        onChange={(event) => setTerm(event.target.value)}
      />

      <span aria-live="polite" className="sr-only">
        {pending ? "Searching" : ""}
      </span>
    </form>
  );
}
