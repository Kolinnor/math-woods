"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { AutoClosingDetails } from "@/components/AutoClosingDetails";
import { MatrixGlyph } from "@/components/MatrixGlyph";
import { ProgressTicks } from "@/components/ProgressTicks";
import { TopologyBlobGlyph } from "@/components/TopologyBlobGlyph";
import type { ProblemDomainOption } from "@/lib/domains";
import type { Dictionary, InterfaceLocale } from "@/lib/i18n/types";
import { domainGlyphTransform } from "@/lib/domain-glyph-offsets";
import { searchFilterHref } from "@/lib/search-filters";

type ProblemDomainStripProps = {
  domains: ProblemDomainOption[];
  initiallyExpanded?: boolean;
  labels: Dictionary["problems"]["domainBrowser"];
  locale: InterfaceLocale;
  contentTypeCounts?: Record<string, { problems: number; exercises: number }>;
  progress?: Record<string, { done: number; total: number }>;
  selectedDomain?: string;
};

function normalized(value: string | undefined) {
  return (value ?? "").toUpperCase();
}

function matchesDomain(value: string, aliases: string[] | undefined, activeDomain: string) {
  return [value, ...(aliases ?? [])].map(normalized).includes(activeDomain);
}

function template(value: string, key: string, replacement: string) {
  return value.replace(`{${key}}`, replacement);
}

export function ProblemDomainStrip({
  domains,
  initiallyExpanded = false,
  labels,
  locale,
  contentTypeCounts,
  progress,
  selectedDomain
}: ProblemDomainStripProps) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const searchParams = useSearchParams();
  const activeDomain = normalized(selectedDomain);
  const domainHref = (domain?: string) => searchFilterHref("/problems", searchParams.toString(), "domain", domain);
  // Alphabetical order; the catch-all "other" domain always stays last.
  const sortedDomains = useMemo(() => [...domains].sort((a, b) => {
    if ((a.value === "other") !== (b.value === "other")) return a.value === "other" ? 1 : -1;
    return a.label.localeCompare(b.label, locale, { sensitivity: "base" });
  }), [domains, locale]);
  const visibleDomains = useMemo(() => {
    if (expanded || sortedDomains.length <= 8) return sortedDomains;

    const firstDomains = sortedDomains.slice(0, 8);
    const activeTopLevelDomain = sortedDomains.find((domain) =>
      matchesDomain(domain.value, domain.aliases, activeDomain)
      || domain.children?.some((child) => matchesDomain(child.value, child.aliases, activeDomain))
    );
    if (!activeTopLevelDomain || firstDomains.some((domain) => domain.value === activeTopLevelDomain.value)) {
      return firstDomains;
    }

    return [...firstDomains.slice(0, 7), activeTopLevelDomain];
  }, [activeDomain, expanded, sortedDomains]);

  return (
    <section id="browse-by-domain" className="problem-domain-strip" aria-labelledby="problem-domain-strip-title">
      <div className="problem-domain-strip-header">
        <div className="problem-domain-strip-title-row">
          <h2 id="problem-domain-strip-title">{labels.title}</h2>
          {domains.length > 8 && (
            <button
              type="button"
              className="problem-domain-visibility-toggle"
              aria-expanded={expanded}
              title={expanded ? labels.collapseDomains : labels.showAllDomains}
              onClick={() => setExpanded((value) => !value)}
            >
              <span>{expanded ? labels.collapseDomains : labels.showAllDomains}</span>
              <ChevronDown size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <div className="problem-domain-tile-grid">
        {visibleDomains.map((domain) => {
          const subdomains = [...(domain.children ?? [])].sort((left, right) => left.label.localeCompare(right.label, locale));
          const activeSubdomain = subdomains.find((subdomain) =>
            matchesDomain(subdomain.value, subdomain.aliases, activeDomain)
          );
          const active = matchesDomain(domain.value, domain.aliases, activeDomain) || Boolean(activeSubdomain);

          return (
            <div key={domain.value} className="problem-domain-tile-shell">
              <Link
                href={domainHref(active ? undefined : domain.value) as never}
                className={active ? "problem-domain-tile active" : "problem-domain-tile"}
                scroll={false}
              >
                <span className="problem-domain-glyph" style={{ backgroundColor: domain.color }}>
                  <span style={{ display: "inline-flex", transform: domainGlyphTransform(domain.value) }}>
                    {domain.value === "general-topology" ? (
                      <TopologyBlobGlyph fill={domain.color} />
                    ) : domain.value === "linear-algebra" ? (
                      <MatrixGlyph />
                    ) : (
                      domain.glyph
                    )}
                  </span>
                </span>
                <span>{domain.label}</span>
                {progress?.[domain.value] && (
                  <>
                    <ProgressTicks
                      done={progress[domain.value].done}
                      total={progress[domain.value].total}
                    />
                    <span className="problem-domain-tile-count">
                      {template(
                        template(labels.solvedCount, "done", String(progress[domain.value].done)),
                        "total",
                        String(progress[domain.value].total)
                      )}
                    </span>
                    {contentTypeCounts?.[domain.value] && (
                      <span className="problem-domain-tile-types">
                        {template(
                          template(labels.contentTypeCount, "problems", String(contentTypeCounts[domain.value].problems)),
                          "exercises",
                          String(contentTypeCounts[domain.value].exercises)
                        )}
                      </span>
                    )}
                  </>
                )}
              </Link>
              {subdomains.length > 0 && (
                <AutoClosingDetails className="problem-domain-subdomains">
                  <summary
                    aria-label={template(labels.showSubdomains, "domain", domain.label)}
                    title={template(labels.showSubdomains, "domain", domain.label)}
                  >
                    <ChevronDown size={12} aria-hidden="true" />
                  </summary>
                  <div className="problem-domain-subdomain-menu">
                    {subdomains.map((subdomain) => (
                      <Link
                        key={subdomain.value}
                        href={domainHref(activeSubdomain?.value === subdomain.value ? undefined : subdomain.value) as never}
                        className={activeSubdomain?.value === subdomain.value ? "active" : undefined}
                        scroll={false}
                      >
                        {subdomain.label}
                      </Link>
                    ))}
                  </div>
                </AutoClosingDetails>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
