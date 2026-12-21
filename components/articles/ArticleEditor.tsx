import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdditionalConceptLinksEditor } from "@/components/AdditionalConceptLinksEditor";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { ProblemCitationEditor } from "@/components/ProblemCitationEditor";
import { ProblemDomainPicker } from "@/components/ProblemDomainPicker";
import { articleAccess, articleSnapshot, articleUrl, emptyArticle, publicArticle } from "@/lib/articles";
import { discardArticleDraft } from "@/lib/actions/article-actions";
import { requireArticleAccess } from "@/lib/article-access";
import { resolveAdditionalConceptLinks } from "@/lib/additional-concept-links-db";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import { prisma } from "@/lib/db";
import { PROBLEM_DOMAINS, translatedDomainOptions } from "@/lib/domains";
import { requireDraftSession } from "@/lib/draft-session";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { canUseModerationTools } from "@/lib/permissions";
import { prepareMarkdownCollectionForTranslation } from "@/lib/translated-markdown";
import { ArticleForm } from "./ArticleForm";

export async function ArticleEditor({ slug, query }: { slug?: string; query: Record<string, string | undefined> }) {
  const [user, locale, t] = await Promise.all([requireArticleAccess(), getInterfaceLocale(), getTranslations()]);
  const fr = locale === "fr";
  const creationKey = slug ? "existing-entry" : requireDraftSession("/explorations/new", query);
  const latest = { orderBy: { version: "desc" }, take: 1, select: { snapshot: true } } as const;
  const entry = slug ? await prisma.explorationArticle.findFirst({
    where: { slug, ...articleAccess(user.id), hiddenAt: null },
    select: { id: true, slug: true, authorId: true, draft: true, publishedAt: true, language: true, version: true,
      editors: { select: { profileSlug: true } }, revisions: latest }
  }) : null;
  if (slug && !entry) notFound();
  const source = !slug && query.translate ? await prisma.explorationArticle.findFirst({
    where: { slug: query.translate, ...publicArticle, originalId: null },
    select: { id: true, slug: true, language: true, title: true, revisions: latest,
      translations: { where: publicArticle, select: { slug: true, language: true }, take: 1 } }
  }) : null;
  if (!slug && query.translate && !source) notFound();
  if (source?.translations.length) redirect(articleUrl(source.translations[0]) as never);
  const language = entry?.language ?? (source ? source.language === "fr" ? "en" : "fr" : locale);
  const text = entry ? articleSnapshot(entry.draft ?? entry.revisions[0].snapshot)
    : source ? articleSnapshot(source.revisions[0].snapshot) : emptyArticle;
  if (source) {
    [text.bodyMarkdown, text.prerequisites] = await prepareMarkdownCollectionForTranslation([text.bodyMarkdown, text.prerequisites], language);
  }
  const owner = !entry || entry.authorId === user.id;
  const key = ["article", user.id, entry?.id ?? creationKey, entry?.version ?? 0].join(":");
  const heading = entry ? (fr ? "Modifier l’exploration" : "Edit exploration")
    : source ? (fr ? "Traduire l’exploration" : "Translate exploration") : (fr ? "Nouvelle exploration" : "New exploration");
  return <ForestPageLayout heroImage="/art/playlists-forest-lodge.webp" titleBelowHero title={heading} className="essay-shell"
    actions={<Link className="button secondary" href={(entry?.publishedAt ? articleUrl(entry) : "/explorations") as never}>
      {entry?.publishedAt ? (fr ? "Version publiée" : "Published version") : "Explorations"}
    </Link>}>
    <ArticleForm key={key} id={entry?.id ?? null} version={entry?.version ?? 0} creationKey={creationKey}
      originalId={source?.id ?? null} fr={fr} saved={Boolean(entry?.draft && query.saved)} owner={owner} published={Boolean(entry?.publishedAt)}>
      {source && <Link href={articleUrl(source) as never}>{source.title}</Link>}
      <div className="essay-fields">
        <label>{fr ? "Titre" : "Title"}<input name="title" defaultValue={text.title} maxLength={CONTENT_LIMITS.title} /></label>
        <label>{fr ? "Langue" : "Language"}
          <select name="language" disabled={Boolean(entry || source)} defaultValue={language}><option value="fr">Français</option><option value="en">English</option></select>
        </label>
      </div>
      <label>{fr ? "Résumé" : "Summary"}<textarea name="summary" defaultValue={text.summary} maxLength={500} rows={2} /></label>
      <div className="essay-composer">
        <MarkdownEditor name="bodyMarkdown" initialValue={text.bodyMarkdown} draftKey={key + ":text"} required={false}
          ariaLabel={fr ? "Texte de l’exploration" : "Exploration text"} maxLength={CONTENT_LIMITS.markdown} minHeight="24rem" />
      </div>
      <ProblemDomainPicker domains={translatedDomainOptions(PROBLEM_DOMAINS, t.home.domainLabels)}
        initialValues={text.domainCodes} inputName="domains" label={t.problems.domainPicker.domains}
        labels={t.problems.domainPicker} locale={locale} maxDomains={3} showSubdomains allowEmpty helpText={null} showSpoilerToggle={false} confirmOther={false} />
      <details open={Boolean(text.prerequisites)}><summary>{fr ? "Prérequis" : "Prerequisites"}</summary>
        <textarea name="prerequisites" aria-label={fr ? "Prérequis" : "Prerequisites"} defaultValue={text.prerequisites} maxLength={CONTENT_LIMITS.longNote} rows={3} />
      </details>
      <AdditionalConceptLinksEditor articleTopics locale={locale} initial={await resolveAdditionalConceptLinks(text.topics, language)} />
      <details open={Boolean(text.citations.length)}><summary>{fr ? "Références" : "References"}</summary>
        <ProblemCitationEditor initial={text.citations} contentType="concept" allowPages={canUseModerationTools(user)} locale={locale} draftKey={key + ":citations"} />
      </details>
      {owner && <details open={Boolean(entry?.editors.length)}><summary>{fr ? "Collaborateurs" : "Collaborators"}</summary>
        <label>{fr ? "Qui peut modifier le brouillon ? Indiquez les identifiants de profil, séparés par des virgules."
          : "Who can edit the draft? Enter profile IDs separated by commas."}
          <input name="editors" autoComplete="off" maxLength={500} defaultValue={entry?.editors.map(e => e.profileSlug).join(", ")} />
        </label>
      </details>}
    </ArticleForm>
    {owner && entry && Boolean(entry.draft) && <details className="essay-discard">
      <summary>{fr ? "Supprimer le brouillon" : "Delete draft"}</summary>
      <form action={discardArticleDraft.bind(null, entry.id, entry.version)}>
        <button type="submit" className="secondary">{fr ? "Confirmer la suppression du brouillon" : "Confirm draft deletion"}</button>
      </form>
    </details>}
  </ForestPageLayout>;
}
