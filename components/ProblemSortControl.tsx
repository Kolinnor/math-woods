"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { saveSearchFilters } from "@/components/LiveSearchForm";

type SortOption = {
  value: string;
  label: string;
};

type ProblemSortControlProps = {
  value: string;
  options: readonly SortOption[];
  label?: string;
  ariaLabel?: string;
  defaultValue?: string;
  persistKey?: string;
};

export function ProblemSortControl({
  value,
  options,
  label = "Sort:",
  ariaLabel = "Sort problems",
  defaultValue = "newest",
  persistKey
}: ProblemSortControlProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  function updateSort(nextValue: string) {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("page");

    if (nextValue === defaultValue) {
      nextParams.delete("sort");
    } else {
      nextParams.set("sort", nextValue);
    }

    const query = nextParams.toString();
    // An empty URL would otherwise restore the previous sort on the next visit.
    saveSearchFilters(persistKey, query);
    router.replace((query ? `${pathname}?${query}` : pathname) as never, { scroll: false });
  }

  return (
    <label className="problems-ledger-sort">
      <span>{label}</span>
      <select aria-label={ariaLabel} onChange={(event) => updateSort(event.target.value)} value={value}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
