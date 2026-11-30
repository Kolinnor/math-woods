import Link from "next/link";
import { cookies } from "next/headers";
import { ForumFilters } from "@/components/forum/ForumFilters";
import { UserName } from "@/components/UserName";
import { findForumTopics, requireForumUser } from "@/lib/forum";
import { forumCopy } from "@/lib/forum-copy";
import { canModerateForum, FORUM_CATEGORIES, forumPage, forumPath } from "@/lib/forum-policy";
import { getInterfaceLocale } from "@/lib/i18n/server";

export default async function ForumPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireForumUser();
  const [params, locale, store] = await Promise.all([searchParams, getInterfaceLocale(), cookies()]);
  const copy = forumCopy[locale];
  const value = (key: string) => typeof params[key] === "string" ? params[key] as string : "";
  const query = value("q").slice(0, 200);
  const categoryValue = params.category === undefined ? store.get("mw-forum-category")?.value ?? "" : value("category");
  const category = FORUM_CATEGORIES.find(item => item === categoryValue) ?? "";
  const languageValue = params.language === undefined ? store.get("mw-forum-language")?.value ?? "" : value("language");
  const language = ["fr", "en"].includes(languageValue) ? languageValue : "";
  const view = ["followed", "unread", "unanswered"].includes(value("view")) ? value("view") : "recent";
  const page = forumPage(value("page"));
  const hidden = canModerateForum(user) && value("hidden") === "1";
  const { topics, hasNext } = await findForumTopics(user.id, { query, category, language, view, page, hidden });
  const href = (changes: Record<string, string>) => `/forum?${new URLSearchParams({ q: query, category, language, view, ...(hidden ? { hidden: "1" } : {}), ...changes })}`;
  return <>
    <header className="forum-heading"><div><h1>Forum</h1><p className="muted">{copy.intro}</p></div><Link className="button" href={"/forum/new" as never}>{copy.newTopic}</Link></header>
    <nav className="forum-tabs" aria-label="Forum">
      {(["recent", "followed", "unread", "unanswered"] as const).map(tab => <Link key={tab} href={href({ view: tab }) as never} aria-current={view === tab ? "page" : undefined}>{copy[tab]}</Link>)}
    </nav>
    <ForumFilters key={`${category}:${language}:${view}:${query}`} locale={locale} query={query} category={category} language={language} view={view} hidden={hidden} />
    {category && <p className="muted">{copy.categoryDescriptions[category]}</p>}
    <div className="forum-topics">
      {!topics.length && <div className="forum-empty"><h2>{copy.empty}</h2><p>{copy.emptyHint}</p></div>}
      {topics.map(topic => {
        const unread = (topic.posts[0]?.number ?? 0) > (topic.memberships[0]?.lastReadNumber ?? 0);
        return <article className="forum-topic-row" key={topic.id}>
          <div><h2><Link href={forumPath(topic.id) as never}>{topic.title}</Link>{unread && <span className="forum-unread" aria-label={copy.newBadge} />}</h2>
            <p className="forum-topic-meta"><span>{copy.categories[topic.category]}</span><span>{topic.language.toUpperCase()}</span>
              {topic.closedAt && <span>{copy.closed}</span>}{topic.hiddenAt && <span>{copy.hidden}</span>}
              {topic.author && <span>{copy.by} <UserName user={topic.author} /></span>}</p></div>
          <div className="forum-topic-stats"><span>{copy.replies(topic.replyCount)}</span><time dateTime={topic.lastActivityAt.toISOString()}>{topic.lastActivityAt.toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "Europe/Paris" })}</time></div>
        </article>;
      })}
    </div>
    <nav className="forum-pagination" aria-label={copy.page}>
      {page > 1 && <Link href={href({ page: String(page - 1) }) as never}>{copy.previous}</Link>}<span>{copy.page} {page}</span>{hasNext && <Link href={href({ page: String(page + 1) }) as never}>{copy.next}</Link>}
    </nav>
    {canModerateForum(user) && <div className="forum-admin-links"><Link href={"/forum/reports" as never}>{copy.moderation}</Link><Link href={href({ hidden: hidden ? "" : "1" }) as never}>{hidden ? copy.recent : copy.showHidden}</Link></div>}
  </>;
}
