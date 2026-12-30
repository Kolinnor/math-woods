import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdditionalConceptLinksEditor } from "@/components/AdditionalConceptLinksEditor";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { ArticleTextEditor } from "./ArticleTextEditor";
import { articlePageNames, articlePageNumber, articlePages } from "@/lib/article-pages";
import { ProblemCitationEditor } from "@/components/ProblemCitationEditor";
import { ProblemDomainPicker } from "@/components/ProblemDomainPicker";
import { articleAccess, articleEditorFilter, articleSnapshot, articleUrl, canEditArticleDraft, draftMetadata, emptyArticle, publicArticle } from "@/lib/articles";
import { discardArticleDraft } from "@/lib/actions/article-actions";
import { requireArticleAccess } from "@/lib/article-access";
import { resolveAdditionalConceptLinks } from "@/lib/additional-concept-links-db";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import { prisma } from "@/lib/db";
import { PROBLEM_DOMAINS, translatedDomainOptions } from "@/lib/domains";
import { requireDraftSession } from "@/lib/draft-session";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { canUseAdminTools, canUseModerationTools } from "@/lib/permissions";
import { prepareMarkdownCollectionForTranslation } from "@/lib/translated-markdown";
import { displayNameForUser } from "@/lib/user-display";
import { ArticleForm } from "./ArticleForm";

export async function ArticleEditor({ slug, query }: { slug?: string; query: Record<string, string | undefined> }) {
  const [user, locale, t] = await Promise.all([requireArticleAccess(), getInterfaceLocale(), getTranslations()]);
  const fr = locale === "fr";
  const creationKey = slug ? "existing-entry" : requireDraftSession("/explorations/new", query);
  const latest = { orderBy: { version: "desc" }, take: 1, select: { snapshot: true } } as const;
  const entry = slug ? await prisma.explorationArticle.findFirst({
    where: { slug, hiddenAt: null, OR: [{ publishedAt: { not: null } }, articleAccess(user.id)] },
    select: { id: true, slug: true, authorId: true, draft: true, publishedAt: true, language: true, version: true,
      editors: { select: { id: true } }, revisions: latest }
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
  const owner = !entry || entry.authorId === user.id;
  const invited = entry && !owner && canEditArticleDraft(user.id, entry);
  const direct = !owner && Boolean(entry?.publishedAt) && (!invited || query.published === "1");
  const draft = direct ? null : entry?.draft;
  const outdated = draftMetadata(draft).outdated === true;
  const text = entry ? articleSnapshot(draft ?? entry.revisions[0].snapshot)
    : source ? articleSnapshot(source.revisions[0].snapshot) : emptyArticle;
  const hike = text.steps.length > 0;
  const canCreateHike = canUseAdminTools(user);
  if (source && hike && !canCreateHike) notFound();
  const texts = [text.prerequisites, ...(hike ? text.steps.map(step => step.bodyMarkdown) : articlePages(text))];
  const [prerequisites, ...pages] = source ? await prepareMarkdownCollectionForTranslation(texts, language) : texts;
  const steps = text.steps.map((step, i) => ({ ...step, bodyMarkdown: pages[i] }));
  const page = articlePageNumber(query.page, hike ? 1 : pages.length);
  const pageNames = entry && !hike
    ? articlePageNames(draftMetadata(draft ?? entry.revisions[0].snapshot).pageNames, pages.length) : [];
  // Only the author can invite people. Filter public names locally while typing.
  const [topics, candidates] = await Promise.all([
    resolveAdditionalConceptLinks(text.topics, language),
    owner ? prisma.user.findMany({
      where: articleEditorFilter(user.id),
      select: { id: true, username: true, displayName: true, profileSlug: true, avatarBackground: true, avatarUrl: true },
      orderBy: { profileSlug: "asc" }
    }) : []
  ]);
  const collaborators = candidates.map(({ id, username, displayName, ...profile }) => ({
    ...profile, name: displayNameForUser({ username, displayName }),
    selected: Boolean(entry?.editors.some(editor => editor.id === id))
  }));
  const key = ["article", user.id, entry?.id ?? creationKey, entry?.version ?? 0].join(":") + (direct ? ":published" : "");
  const heading = entry ? (fr ? "Modifier l’exploration" : "Edit exploration")
    : source ? (fr ? "Traduire l’exploration" : "Translate exploration") : (fr ? "Nouvelle exploration" : "New exploration");
  return <ForestPageLayout heroImage="/art/playlists-forest-lodge.webp" titleBelowHero title={heading}
    className="essay-shell concept-detail-page" workspaceClassName="concept-detail-workspace"
    actions={<Link className="button secondary" href={(entry?.publishedAt ? articleUrl(entry, page) : "/explorations") as never}>
      {entry?.publishedAt ? (fr ? "Version publiée" : "Published version") : "Explorations"}
    </Link>}>
    <ArticleForm key={key} initialThumbnail={text.thumbnail} id={entry?.id ?? null} version={entry?.version ?? 0} creationKey={creationKey} collaborators={collaborators}
      originalId={source?.id ?? null} fr={fr} saved={Boolean(draft && query.saved)} owner={owner} direct={direct} outdated={outdated} published={Boolean(entry?.publishedAt)}>
      {direct && <p className="muted text-sm">{fr
        ? "Vous modifiez la version publiée. Vos changements seront signés et le brouillon de l’auteur restera intact."
        : "You are editing the published version. Your changes will be credited to you and the author’s draft will stay intact."}</p>}
      {invited && entry.publishedAt && <Link href={("/explorations/" + entry.slug + "/edit" + (direct ? "" : "?published=1")) as never}>
        {direct ? (fr ? "Ouvrir le brouillon partagé" : "Open shared draft") : (fr ? "Modifier la version publiée" : "Edit published version")}
      </Link>}
      {outdated && entry && <p className="quality-banner" role="status">
        {fr ? "Une nouvelle version a été publiée depuis la rédaction de ce brouillon. " : "A newer version has been published since this draft was written. "}
        <Link href={articleUrl(entry, page) as never} target="_blank" rel="noopener">
          {fr ? "Consulter la dernière version" : "View the latest version"}
        </Link>
      </p>}
      {source && <Link href={articleUrl(source, page) as never}>{source.title}</Link>}
      <div className="essay-fields">
        <label>{fr ? "Titre" : "Title"}<input name="title" defaultValue={text.title} maxLength={CONTENT_LIMITS.title} /></label>
        <label>{fr ? "Langue" : "Language"}
          <select name="language" disabled={Boolean(entry || source)} defaultValue={language}><option value="fr">Français</option><option value="en">English</option></select>
        </label>
      </div>
      <label>{fr ? "Résumé pour la liste des explorations" : "Summary for the explorations list"}<textarea name="summary" defaultValue={text.summary} maxLength={500} rows={2} /></label>
      <ArticleTextEditor canChooseFormat={canCreateHike || hike} pages={hike ? [] : pages} pageNames={pageNames}
        steps={steps} start={page} draftKey={key} fr={fr} />
      <ProblemDomainPicker domains={translatedDomainOptions(PROBLEM_DOMAINS, t.home.domainLabels)}
        initialValues={text.domainCodes} inputName="domains" label={t.problems.domainPicker.domains}
        labels={t.problems.domainPicker} locale={locale} maxDomains={3} showSubdomains allowEmpty helpText={null} showSpoilerToggle={false} />
      <details open={Boolean(prerequisites)}><summary>{fr ? "Prérequis" : "Prerequisites"}</summary>
        <textarea name="prerequisites" aria-label={fr ? "Prérequis" : "Prerequisites"} defaultValue={prerequisites} maxLength={CONTENT_LIMITS.longNote} rows={3} />
      </details>
      <AdditionalConceptLinksEditor articleTopics locale={locale} initial={topics} />
      <details open={Boolean(text.citations.length)}><summary>{fr ? "Références" : "References"}</summary>
        <ProblemCitationEditor initial={text.citations} contentType="concept" allowPages={canUseModerationTools(user)} locale={locale} draftKey={key + ":citations"} />
      </details>
    </ArticleForm>
    {owner && entry && Boolean(entry.draft) && <details className="essay-discard">
      <summary>{fr ? "Supprimer le brouillon" : "Delete draft"}</summary>
      <form action={discardArticleDraft.bind(null, entry.id, entry.version)}>
        <button type="submit" className="secondary">{fr ? "Confirmer la suppression du brouillon" : "Confirm draft deletion"}</button>
      </form>
    </details>}
  </ForestPageLayout>;
}
