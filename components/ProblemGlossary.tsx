import Link from "next/link";
import { GlossaryTable } from "@/components/GlossaryTable";
import { glossaryCopy, glossaryEntriesForContent, sortGlossaryEntries } from "@/lib/glossary";
import { loadGlossaryEntries } from "@/lib/glossary-db";

/**
 * Collapsed panel listing the glossary notations found in the formulas of a problem
 * statement or a concept; a notation with several meanings is resolved by domain.
 */
export async function ProblemGlossary({ markdown, domainCodes, locale, kind = "problem" }: { markdown: string; domainCodes: readonly string[]; locale: string; kind?: "problem" | "concept" }) {
  const { entries } = await loadGlossaryEntries();
  const found = sortGlossaryEntries(glossaryEntriesForContent(entries, markdown, domainCodes), locale);
  if (found.length === 0) return null;

  const copy = glossaryCopy(locale);

  return (
    <details className="problem-glossary zen-hide">
      <summary>
        <span>{kind === "concept" ? copy.conceptSummary : copy.problemSummary}</span>
        <span className="problem-glossary-count">{found.length}</span>
      </summary>
      <div className="problem-glossary-body">
        <GlossaryTable entries={found} locale={locale} />
        <Link href={"/glossary" as never} className="problem-glossary-all">{copy.openGlossary}</Link>
      </div>
    </details>
  );
}
