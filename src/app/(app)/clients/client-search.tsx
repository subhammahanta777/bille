"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { SearchInput } from "@/components/ui";

/**
 * The directory search box — {component.search-input}, the 44px pill.
 *
 * It is a real `GET` form first: without JavaScript, pressing enter navigates
 * to `/clients?q=…` and the server renders the filtered list. With JavaScript
 * it also searches as you type, on a 250ms debounce, using `replace` so the
 * back button steps out of the list rather than back through every keystroke.
 */
export interface ClientSearchProps {
  /** Current query, from the URL. */
  value: string;
  /** Filter chip to preserve while searching. */
  filter: string;
}

const DEBOUNCE_MS = 250;

export function ClientSearch({ value, filter }: ClientSearchProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [term, setTerm] = useState(value);
  const latest = useRef(value);

  // Keep in step when the URL changes from somewhere else (a filter chip, the
  // back button) without clobbering what is being typed right now.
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
      if (filter !== "active") params.set("filter", filter);
      const query = params.toString();

      startTransition(() => {
        router.replace(query === "" ? "/clients" : `/clients?${query}`, { scroll: false });
      });
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [term, filter, router]);

  return (
    <form action="/clients" method="get" className="w-full max-w-[420px]" role="search">
      {filter !== "active" ? <input type="hidden" name="filter" value={filter} /> : null}

      <SearchInput
        name="q"
        aria-label="Search clients"
        placeholder="Search name, contact, email, VAT number"
        value={term}
        onChange={(event) => setTerm(event.target.value)}
      />

      <span aria-live="polite" className="sr-only">
        {pending ? "Searching" : ""}
      </span>
    </form>
  );
}
