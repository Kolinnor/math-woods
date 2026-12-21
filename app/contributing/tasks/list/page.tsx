import type { Route } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { UserAvatar } from "@/components/UserAvatar";
import { contributionTaskItems } from "@/lib/contribution-task-items";
import { contributionTaskCopyKey, parseContributionTaskKey } from "@/lib/contribution-tasks";
import { getTranslations } from "@/lib/i18n/server";
import { contentLanguageLabel } from "@/lib/languages";
import { displayNameForUser } from "@/lib/user-display";

export const dynamic = "force-dynamic";

export default async function ContributionTaskListPage({
  searchParams
}: {
  searchParams: Promise<{ task?: string }>;
}) {
  const task = parseContributionTaskKey((await searchParams).task);
  if (!task) redirect("/contributing/tasks");
  const [t, items] = await Promise.all([getTranslations(), contributionTaskItems(task)]);
  const copy = t.contributionTasks;
  const taskCopy = copy.tasks[contributionTaskCopyKey(task)];

  return (
    <ForestPageLayout
      className="contribution-tasks-page"
      title={taskCopy.title}
      description={taskCopy.description}
      heroImage="/art/oak-grove.jpg"
      heroAlt="Ivan Shishkin, Oak Grove"
      meta={<p>{copy.remaining(items.length)}</p>}
      actions={<Link href="/contributing/tasks" className="button secondary">{copy.listBack}</Link>}
    >
      {items.length === 0 ? (
        <p className="success-text">{copy.listEmpty}</p>
      ) : (
        <ul className="contribution-task-previews">
          {items.map((item) => (
            <li key={item.href} className="contribution-task-preview">
              <div className="contribution-task-preview-heading">
                <Link href={item.href as Route} className="contribution-task-preview-title">{item.title}</Link>
                <span className="content-language-badge" title={contentLanguageLabel(item.language)}>{item.language.toUpperCase()}</span>
                {item.owner && (
                  <span className="contribution-task-preview-owner">
                    <UserAvatar user={item.owner} size="xs" />
                    {displayNameForUser(item.owner)}
                  </span>
                )}
              </div>
              {/* Short, non-interactive glimpse of the statement: the whole card opens the page. */}
              <div className="contribution-task-preview-body" aria-hidden="true">
                <MarkdownBlock html={item.bodyHtml} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </ForestPageLayout>
  );
}
