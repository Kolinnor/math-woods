import { Prisma } from "@prisma/client";
import Link from "next/link";
import { BookOpen, ChevronDown, Clock3, Footprints, PenLine, Search } from "lucide-react";
import { ConceptStatusBadge } from "@/components/ConceptStatusBadge";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { ArticleDelete } from "@/components/articles/ArticleDelete";
import { ArticleRowActions } from "@/components/articles/ArticleRowActions";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { UserName } from "@/components/UserName";
import { articleAccess, articleDate, articleLink, articlePerson, articleSnapshot, articleUrl, publicArticle } from "@/lib/articles";
import { moderateArticle } from "@/lib/actions/article-actions";
import { requireArticleAccess } from "@/lib/article-access";
import { prisma } from "@/lib/db";
import { domainCodeAliases, PROBLEM_DOMAINS, translatedDomainLabel, translatedDomainOptions } from "@/lib/domains";
import { hikeState } from "@/lib/hike";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { canUseAdminTools } from "@/lib/permissions";
import { renderMarkdownForContentLanguage } from "@/lib/translated-markdown";
import { getPreferredContentLanguage } from "@/lib/server-language";

const pageSize = 20;
type Query = { q?: string; domain?: string; scope?: string; sort?: string; page?: string };

export default async function ExplorationsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, user, locale, language, t] = await Promise.all([
    searchParams, requireArticleAccess(), getInterfaceLocale(), getPreferredContentLanguage(), getTranslations()
  ]);
  const fr = locale === "fr";
  const canModerate = user && canUseAdminTools(user);
  const scopes = [
    { key: "all", label: fr ? "Toutes" : "All" },
    ...(user ? [{ key: "mine", label: fr ? "Mes explorations" : "My explorations" },
      { key: "saved", label: fr ? "À voir plus tard" : "Watch later" }] : []),
    ...(canModerate ? [{ key: "hidden", label: fr ? "Masquées" : "Hidden" }] : [])
  ];
  const scope = scopes.find(s => s.key === query.scope)?.key ?? "all";
  const mine = scope === "mine", hidden = scope === "hidden";
  const page = Math.max(1, Math.min(10000, Math.trunc(Number(query.page)) || 1));
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 120) : "";
  const domains = translatedDomainOptions(PROBLEM_DOMAINS, t.home.domainLabels);
  const domain = domains.find(d => d.value === query.domain)?.value;
  const popular = query.sort === "popular";
  const search = { contains: q, mode: "insensitive" } as const;
  const filters: Prisma.ExplorationArticleWhereInput = {
    ...(domain && { domainCodes: { hasSome: domainCodeAliases(domain) } }),
    ...(q && { OR: [{ title: search }, { summary: search }, { author: { username: search } }, { author: { displayName: search } },
      ...(mine ? [{ draftTitle: search }] : [])] })
  };
  const preferred = { ...publicArticle, ...filters, language };
  // Only collapse translations that actually match the filters. A saved article
  // or a shared draft should always open in the language selected by its owner.
  const visibility: Prisma.ExplorationArticleWhereInput = mine && user ? { ...articleAccess(user.id), hiddenAt: null }
    : hidden && canModerate ? { publishedAt: { not: null }, hiddenAt: { not: null } }
    : scope === "saved" && user ? { ...publicArticle, savedBy: { some: { id: user.id } } }
    : { ...publicArticle, translations: { none: preferred }, NOT: { original: { is: preferred } } };
  const rows = await prisma.explorationArticle.findMany({
    where: { AND: [visibility, filters] },
    select: { ...articleLink, version: hidden, publishedAt: true, domainCodes: true, summary: true, prerequisites: true, reviewedById: true,
      thumbnail: true, draftTitle: mine, draftThumbnail: mine,
      authorId: true, likedBy: { where: { id: user.id }, select: { id: true } }, savedBy: { where: { id: user.id }, select: { id: true } },
      author: { select: articlePerson }, _count: { select: { likedBy: true, comments: true } } },
    orderBy: mine ? [{ updatedAt: "desc" }, { id: "desc" }] : [
      ...(popular ? [{ likedBy: { _count: "desc" as const } }] : []), { publishedAt: "desc" }, { id: "desc" }
    ], take: pageSize + 1, skip: (page - 1) * pageSize
  });
  const hikes = new Map((await prisma.explorationProgress.findMany({
    where: { userId: user.id, articleId: { in: rows.map(row => row.id) }, article: publicArticle },
    select: { articleId: true, stepId: true, completedStepIds: true,
      article: { select: { revisions: { orderBy: { version: "desc" }, take: 1, select: { snapshot: true } } } } }
  })).map(({ articleId, article, ...progress }) => {
    const steps = articleSnapshot(article.revisions[0].snapshot).steps;
    const { completed } = hikeState(steps, progress);
    return [articleId, { total: steps.length, done: completed.length, ended: progress.stepId === null }];
  }));
  // Counted by the database: the full texts stay there. Authors see their draft, the others the last publication.
  const facts = new Map(rows.length ? (await prisma.$queryRaw<{ id: number; steps: number; pages: number; prerequisites: string | null }[]>`
    SELECT "id", CASE WHEN jsonb_typeof("text"->'steps') = 'array' THEN jsonb_array_length("text"->'steps') ELSE 0 END AS "steps",
      1 + CASE WHEN jsonb_typeof("text"->'additionalPages') = 'array' THEN jsonb_array_length("text"->'additionalPages') ELSE 0 END AS "pages",
      "text"->>'prerequisites' AS "prerequisites"
    FROM (SELECT a."id", COALESCE(CASE WHEN ${mine} THEN a."draft" END,
      (SELECT r."snapshot" FROM "ExplorationArticleRevision" r WHERE r."articleId" = a."id" ORDER BY r."version" DESC LIMIT 1)) AS "text"
      FROM "ExplorationArticle" a WHERE a."id" IN (${Prisma.join(rows.map(row => row.id))})) entry`).map(entry => [entry.id, entry]) : []);
  const requirements = await Promise.all(rows.map(async row => renderMarkdownForContentLanguage(facts.get(row.id)?.prerequisites ?? "", row.language)));
  const href = (target: string, n = 1) => {
    const params = new URLSearchParams();
    if (target !== "all") params.set("scope", target);
    if (q) params.set("q", q);
    if (domain) params.set("domain", domain);
    if (popular) params.set("sort", "popular");
    if (n > 1) params.set("page", String(n));
    return ("/explorations" + (params.size ? "?" + params : "")) as never;
  };
  const placeholder = fr ? "Titre, résumé ou auteur" : "Title, summary or author";
  const writeLabel = fr ? "Écrire une exploration" : "Write an exploration";
  return <ForestPageLayout className="essay-shell concepts-page-shell" workspaceClassName="concept-browser-workspace"
    heroImage="/art/playlists-forest-lodge.webp" title="Explorations"
    actions={<Link className="button browse-contribute essay-write" href="/explorations/new" aria-label={writeLabel}>
      <PenLine size={16} aria-hidden="true" />
      <span className="essay-write-full">{writeLabel}</span>
      <span className="essay-write-short">{fr ? "Écrire" : "Write"}</span>
    </Link>}>
    {user && <nav className="essay-scopes">{scopes.map(s =>
      <Link key={s.key} aria-current={scope === s.key ? "page" : undefined} href={href(s.key)}>
        {s.key === "saved" && <Clock3 size={14} />}{s.label}
      </Link>)}</nav>}
    <form className="essay-search" action="/explorations" key={[q, domain, scope, popular].join(":")}>
      {scope !== "all" && <input type="hidden" name="scope" value={scope} />}
      <input type="search" name="q" defaultValue={q} aria-label={placeholder} placeholder={placeholder} maxLength={120} />
      <select name="domain" defaultValue={domain ?? ""} aria-label={fr ? "Domaine" : "Subject"}>
        <option value="">{fr ? "Tous les domaines" : "All subjects"}</option>
        {domains.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
      </select>
      {!mine && <select name="sort" defaultValue={popular ? "popular" : "recent"} aria-label={fr ? "Trier par" : "Sort by"}>
        <option value="recent">{fr ? "Plus récentes" : "Newest"}</option>
        <option value="popular">{fr ? "Plus appréciées" : "Most liked"}</option>
      </select>}
      <button type="submit" className="secondary" aria-label={fr ? "Rechercher" : "Search"}><Search size={17} /></button>
    </form>
    <div className="essay-list">
      {!rows.length && <div className="essay-empty">
        {q || domain || page > 1 ? <>{fr ? "Aucun résultat." : "No results."} <Link href={("/explorations?scope=" + scope) as never}>{fr ? "Effacer les filtres" : "Reset filters"}</Link></>
        : scope === "saved" ? (fr ? "Aucune exploration à voir plus tard." : "Nothing to watch later yet.")
        : hidden ? (fr ? "Aucune exploration masquée." : "No hidden explorations.")
        : (fr ? "Aucune exploration pour le moment." : "No explorations yet.")}
      </div>}
      {rows.slice(0, pageSize).map((row, i) => {
        const draft = mine && row.draftTitle != null;
        const hike = hikes.get(row.id);
        const { steps = 0, pages = 1, prerequisites } = facts.get(row.id) ?? {};
        const title = draft ? row.draftTitle : row.title;
        const thumbnail = draft ? row.draftThumbnail : row.thumbnail;
        const target = (mine ? "/explorations/" + row.slug + "/edit" : articleUrl(row)) as never;
        const image = thumbnail && <img className="essay-thumbnail" loading="lazy" decoding="async" src={thumbnail} alt="" />;
        return <article className="essay-row" key={row.id} data-form={steps ? "hike" : "article"}>
          {image && (hidden ? image : <Link className="essay-thumbnail-link" tabIndex={-1} aria-hidden="true" href={target}>{image}</Link>)}
          <div className="concept-ledger-title-row">
            <h2>{hidden ? row.title : <Link href={target}>
              <AsyncMarkdownInline markdown={title || (fr ? "Sans titre" : "Untitled")} />
            </Link>}</h2>
            {row.publishedAt && !draft && <ConceptStatusBadge status={row.reviewedById ? "REVIEWED" : "USABLE"}
              label={row.reviewedById ? t.quality.REVIEWED : t.quality.UNREVIEWED} />}
          </div>
          <div className="essay-facts">
            <span className="essay-form-badge">{steps ? <Footprints size={14} aria-hidden /> : <BookOpen size={14} aria-hidden />}{steps ? (fr ? "Randonnée" : "Hike") : "Article"}</span>
            <span>{steps ? `${steps} ${fr ? "étape" : "step"}${steps > 1 ? "s" : ""}` : `${pages} page${pages > 1 ? "s" : ""}`}</span>
            {prerequisites?.trim() ? <details>
              <summary>{fr ? "Prérequis" : "Prerequisites"}<ChevronDown size={14} aria-hidden /></summary>
              <MarkdownBlock html={requirements[i]} />
            </details> : <span>{fr ? "Prérequis : aucun" : "Prerequisites: none"}</span>}
          </div>
          <div className="concept-ledger-meta">
            {row.domainCodes.length > 0 && <span>{row.domainCodes.map(code => translatedDomainLabel(code, t.home.domainLabels)).join(" · ")}</span>}
            {row.language !== language && <span>{row.language.toUpperCase()}</span>}
            {draft && <span>{fr ? "Brouillon" : "Draft"}</span>}
          </div>
          {!draft && row.summary && <p><AsyncMarkdownInline markdown={row.summary} /></p>}
          <div className="essay-meta">
            <Link href={`/profile/${row.author.profileSlug}`}><UserName user={row.author} /></Link>
            {row.publishedAt && <time>{articleDate(row.publishedAt, fr)}</time>}
            {hike && <Link className="hike-resume" href={articleUrl(row) as never}><Footprints size={15} />{hike.ended
              ? (fr ? `Aventure terminée (${hike.done}/${hike.total})` : `Adventure over (${hike.done}/${hike.total})`)
              : fr ? `Reprendre la randonnée (${hike.done}/${hike.total})` : `Resume the hike (${hike.done}/${hike.total})`}</Link>}
            {mine && row.publishedAt && <Link href={articleUrl(row) as never}>{fr ? "Version publiée" : "Published version"}</Link>}
            {hidden && <form action={moderateArticle.bind(null, row.id, false)}><button className="secondary">{fr ? "Rétablir" : "Restore"}</button></form>}
            {hidden && <ArticleDelete entry={row} fr={fr} />}
            {row.publishedAt && !hidden && <ArticleRowActions id={row.id} fr={fr} own={row.authorId === user.id} liked={row.likedBy.length > 0} likes={row._count.likedBy}
              later={row.savedBy.length > 0} comments={row._count.comments} />}
          </div>
        </article>;
      })}
    </div>
    <nav className="essay-meta">
      {page > 1 && <Link href={href(scope, page - 1)}>{fr ? "Précédente" : "Previous"}</Link>}
      {rows.length > pageSize && <Link href={href(scope, page + 1)}>{fr ? "Suivante" : "Next"}</Link>}
    </nav>
  </ForestPageLayout>;
}
