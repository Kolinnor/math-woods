"use client";

import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

// Keep a single set of form fields mounted at every width, including when
// collapsed. LiveSearchForm serializes all of them on each search.
export function BrowseFilters({ locale, domains, domain, expanded, active, random, children }: {
  locale: "fr" | "en";
  domains?: string;
  domain?: string;
  expanded?: boolean;
  active: (string | false | null | undefined)[];
  random?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  // Selecting a domain returns to the results without resetting other fields.
  const [panel, setPanel] = useState<"filters" | { domain?: string } | null>(expanded ? { domain } : null);
  const domainsOpen = panel !== null && panel !== "filters" && panel.domain === domain;
  const choices = active.filter(Boolean);
  return (
    <>
      <div className="browse-tools">
        {domains && <button type="button" className="secondary browse-domains" aria-controls="browse-by-domain"
          aria-expanded={domainsOpen} onClick={() => setPanel(domainsOpen ? null : { domain })}>
          {domains}<ChevronDown size={16} aria-hidden="true" />
        </button>}
        <button type="button" className="secondary" aria-controls={id} aria-expanded={panel === "filters"}
          onClick={() => setPanel(panel === "filters" ? null : "filters")}>
          <SlidersHorizontal size={15} aria-hidden="true" />{locale === "fr" ? "Filtres" : "Filters"}
          {choices.length > 0 && <span>({choices.length})</span>}
        </button>
        {random}
      </div>
      {(domain || choices.length > 0) && (
        <p className="browse-active">{[domain, ...choices].filter(Boolean).join(" · ")}</p>
      )}
      <div className="browse-filter-fields" id={id} data-expanded={panel === "filters"}>{children}</div>
    </>
  );
}

export function BrowseActions({ locale, children, className = "" }: { className?: string; locale: "fr" | "en"; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button type="button" className="browse-contribute" aria-controls={id} aria-expanded={open}
        onClick={() => setOpen(!open)}>
        {locale === "fr" ? "Contribuer" : "Contribute"} <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div className={`browse-actions ${className}`} id={id} data-expanded={open}>{children}</div>
    </>
  );
}
