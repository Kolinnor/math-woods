import Link from "next/link";
import { GlossaryTable } from "@/components/GlossaryTable";
import { glossaryCopy, glossaryEntriesInMarkdown, sortGlossaryEntries } from "@/lib/glossary";
import { loadGlossaryEntries } from "@/lib/glossary-db";

/** Collapsed panel listing the glossary notations found in the formulas of a problem statement. */
export async function ProblemGlossary({ markdown, locale }: { markdown: string; locale: string }) {
  const { entries } = await loadGlossaryEntries();
  const found = sortGlossaryEntries(glossaryEntriesInMarkdown(entries, markdown), locale);
  if (found.length === 0) return null;

  const copy = glossaryCopy(locale);

  return (
    <details className="problem-glossary zen-hide">
      <summary>
        <span>{copy.problemSummary}</span>
        <span className="problem-glossary-count">{found.length}</span>
      </summary>
      <div className="problem-glossary-body">
        <GlossaryTable entries={found} locale={locale} />
        <Link href={"/glossary" as never} className="problem-glossary-all">{copy.openGlossary}</Link>
      </div>
    </details>
  );
}
