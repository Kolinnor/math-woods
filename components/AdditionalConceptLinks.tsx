import Link from "next/link";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { notationMarkdown } from "@/lib/additional-concept-links";
import { resolveAdditionalConceptLinks } from "@/lib/additional-concept-links-db";
import { resolveConceptLinksForLanguage, resolveConceptTitlesForLanguage } from "@/lib/translated-markdown";
import { missingConceptHref } from "@/lib/wikilinks";

type Target = { href: string; title: string; language?: string; notation?: string; missing?: boolean };

export async function LinkedConcepts({ source, links, heading, className }: {
  source: { language: string; additionalConceptSlugs: string[]; additionalConceptNotations: unknown };
  links: { targetSlug: string; exists: boolean; label: string | null }[];
  heading: string;
  className: string;
}) {
  const { language, additionalConceptSlugs, additionalConceptNotations } = source;
  // The index also contains the manual links. Resolve each of those only once.
  const selected = new Set(additionalConceptSlugs);
  const inline = links.filter(link => !selected.has(link.targetSlug));
  const slugs = inline.filter(link => link.exists).map(link => link.targetSlug);
  const [manual, targets, titles] = await Promise.all([
    resolveAdditionalConceptLinks(additionalConceptSlugs, language, undefined, additionalConceptNotations),
    resolveConceptLinksForLanguage(slugs, language),
    resolveConceptTitlesForLanguage(slugs, language)
  ]);

  // Translations and aliases can give different slugs the same destination.
  const ordered = new Map<string, Target>();
  for (const { slug, title, language, notation } of manual) {
    const href = `/concepts/${slug}`;
    ordered.set(href, { href, title, language, notation });
  }
  for (const link of inline) {
    const target = targets.get(link.targetSlug);
    const title = titles.get(link.targetSlug) ?? (!link.exists && link.label ? link.label : link.targetSlug.replaceAll("-", " "));
    const href = link.exists ? target?.href ?? `/concepts/${link.targetSlug}` : missingConceptHref(title);
    if (!ordered.has(href)) ordered.set(href, { href, title, language: target?.language, missing: !link.exists });
  }

  if (!ordered.size) return null;
  return <section className={className}>
    <h2 className="mb-3 font-semibold">{heading}</h2>
    <div className="grid gap-2 text-sm">
      {Array.from(ordered.values(), item => (
        <Link key={item.href} href={item.href as never} className={item.missing ? "wiki-link missing" : "wiki-link"}>
          {item.notation && <><AsyncMarkdownInline className="linked-concept-notation" markdown={notationMarkdown(item.notation)} />{" : "}</>}
          <AsyncMarkdownInline markdown={item.title} />
          {item.language && <ContentLanguageFallback language={item.language} expectedLanguage={language} />}
        </Link>
      ))}
    </div>
  </section>;
}
