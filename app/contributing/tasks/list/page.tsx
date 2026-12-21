import type { Route } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { UserAvatar } from "@/components/UserAvatar";
import { LibraryPagination } from "@/components/library/LibraryPagination";
import { contributionTaskPage } from "@/lib/contribution-task-items";
import { contributionTaskCopyKey, parseContributionTaskKey } from "@/lib/contribution-tasks";
import { prisma } from "@/lib/db";
import { contributionPreviewHtml } from "@/lib/contribution-preview";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { contentLanguageLabel } from "@/lib/languages";
import { displayNameForUser } from "@/lib/user-display";

export const dynamic = "force-dynamic";

export default async function ContributionTaskListPage({
  searchParams
}: {
  searchParams: Promise<{ task?: string; page?: string }>;
}) {
  const params = await searchParams;
  const task = parseContributionTaskKey(params.task);
  if (!task) redirect("/contributing/tasks");
  const [t, locale, { items, count, page, totalPages }] = await Promise.all([
    getTranslations(), getInterfaceLocale(), contributionTaskPage(prisma, task, Number(params.page))
  ]);
  const copy = t.contributionTasks;
  const taskCopy = copy.tasks[contributionTaskCopyKey(task)];
  return (
    <ForestPageLayout
      className="contribution-tasks-page"
      title={taskCopy.title}
      description={taskCopy.description}
      heroImage="/art/oak-grove.jpg"
      heroAlt="Ivan Shishkin, Oak Grove"
      meta={<p>{copy.remaining(count)}</p>}
      actions={<Link href="/contributing/tasks" className="button secondary">{copy.listBack}</Link>}
    >
      {items.length === 0 ? <p className="success-text">{copy.listEmpty}</p> : (
        <ul className="contribution-task-previews">
          {items.map(item => (
            <li key={item.id}>
              <div className="contribution-task-preview-heading">
                <Link href={item.href as Route} prefetch={false}>
                  <AsyncMarkdownInline markdown={item.title} />
                </Link>
                <span className="content-language-badge" title={contentLanguageLabel(item.language)}>{item.language.toUpperCase()}</span>
                {item.owner && (
                  <span className="contribution-task-owner">
                    <UserAvatar user={item.owner} size="xs" />
                    {displayNameForUser(item.owner)}
                  </span>
                )}
              </div>
              <div className="contribution-task-excerpt prose-math" aria-hidden="true" inert
                dangerouslySetInnerHTML={{ __html: contributionPreviewHtml(item.bodyHtml) }} />
            </li>
          ))}
        </ul>
      )}
      <LibraryPagination pathname="/contributing/tasks/list" query={{ task }} label={taskCopy.title}
        page={page} totalPages={totalPages} locale={locale} />
    </ForestPageLayout>
  );
}
