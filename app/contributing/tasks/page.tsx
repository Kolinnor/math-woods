import { DailyContribution } from "@/components/DailyContribution";
import type { Route } from "next";
import Link from "next/link";
import { BookOpen, BookOpenText, Languages, ListChecks } from "lucide-react";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { ContributionTasksTabs } from "@/components/ContributionTasksTabs";
import { FieldHelp } from "@/components/FieldHelp";
import { getCurrentUser } from "@/lib/auth";
import { CONCEPT_TASKS, PROBLEM_TASKS, TRANSLATION_TASKS, contributionTaskCopyKey, contributionTaskListHref, type ContributionTaskKey } from "@/lib/contribution-tasks";
import { contributionTaskCounts } from "@/lib/contribution-task-items";
import { conceptsToClassifyCount } from "@/lib/concept-classification";
import { classificationCopy } from "@/lib/concept-classification-copy";
import { prisma } from "@/lib/db";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { canUseAdminTools, canUseModerationTools } from "@/lib/permissions";
import { siteImprovementCopy } from "@/lib/site-improvements";

export const dynamic = "force-dynamic";

type Task = {
  key: ContributionTaskKey;
  title: string;
  description: string;
  help?: string;
  remaining: number;
  total: number;
};

function TaskCard({ task, buttonLabel, listLabel, completeLabel }: { task: Task; buttonLabel: string; listLabel: string; completeLabel: string }) {
  const completed = Math.max(0, task.total - task.remaining);
  const progress = task.remaining ? Math.floor((completed / task.total) * 100) : 100;

  return (
    <article className={`contribution-task-card${task.remaining === 0 ? " contribution-task-complete" : ""}`}>
      <header>
        <div>
          <h3 className="contribution-task-title">
            {task.title}{task.help && <> <FieldHelp text={task.help} /></>}
          </h3>
          <p>{task.description}</p>
        </div>
        <strong className="contribution-task-count">
          {task.remaining} <span>/ {task.total}</span>
        </strong>
      </header>
      <div className="contribution-task-progress" role="progressbar" aria-label={task.title} aria-valuenow={progress}>
        <span style={{ width: `${progress}%` }} />
      </div>
      <footer>
        <span>{task.remaining === 0 ? completeLabel : `${progress}%`}</span>
        {task.remaining > 0 && (
          <div className="contribution-task-actions">
            <Link href={contributionTaskListHref(task.key) as Route} className="button secondary" prefetch={false}>{listLabel}</Link>
            <a href={`/contributing/tasks/random?task=${task.key}`} className="button secondary">
              {buttonLabel}
            </a>
          </div>
        )}
      </footer>
    </article>
  );
}

export default async function ContributionTasksPage() {
  const [counts, toClassify, t, interfaceLocale, user] = await Promise.all([
    contributionTaskCounts(prisma),
    conceptsToClassifyCount(prisma),
    getTranslations(),
    getInterfaceLocale(),
    getCurrentUser()
  ]);
  const copy = t.contributionTasks;
  const improvementCopy = siteImprovementCopy(interfaceLocale);
  function taskCard(key: ContributionTaskKey): Task {
    const { remaining, total } = counts.get(key)!;
    return { key, ...copy.tasks[contributionTaskCopyKey(key)], remaining, total };
  }
  const sections = [
    {
      title: copy.concepts,
      icon: BookOpen,
      tasks: CONCEPT_TASKS.map(taskCard),
      showClassification: true,
      guideHref: user && canUseAdminTools(user) ? "/contributing/guides/concepts" : null
    },
    { title: copy.problems, icon: ListChecks, tasks: PROBLEM_TASKS.map(taskCard), guideHref: null },
    { title: copy.translations, icon: Languages, tasks: TRANSLATION_TASKS.map(taskCard), guideHref: null }
  ];
  const remaining = sections.flatMap((section) => section.tasks).reduce((sum, task) => sum + task.remaining, toClassify);

  return (
    <ForestPageLayout
      className="contribution-tasks-page"
      title={copy.title}
      description={copy.description}
      heroImage="/art/oak-grove.jpg"
      heroAlt="Ivan Shishkin, Oak Grove"
      meta={<p>{copy.remaining(remaining)}</p>}
      actions={<Link href="/contributing" className="button secondary">{interfaceLocale === "fr" ? "Voir les demandes" : "View requests"}</Link>}
    >
      <ContributionTasksTabs
        current="content"
        labels={{ content: improvementCopy.tabTasks, site: improvementCopy.tabImprovements }}
        showSiteImprovements={Boolean(user && canUseModerationTools(user))}
      />
      <DailyContribution />
      <div className="contribution-task-sections">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <section key={section.title} className="contribution-task-section">
              <header className="contribution-task-section-heading">
                <div>
                  <Icon size={20} aria-hidden="true" />
                  <h2>{section.title}</h2>
                </div>
                {section.guideHref && (
                  <Link href={section.guideHref as Route} className="contribution-task-guide-link">
                    <BookOpenText size={15} aria-hidden="true" />
                    {copy.conceptGuide}
                  </Link>
                )}
              </header>
              <div className="contribution-task-grid">
                {section.tasks.map((task) => <TaskCard key={task.key} task={task} buttonLabel={copy.openRandom} listLabel={copy.viewList} completeLabel={copy.complete} />)}
              </div>
              {section.showClassification && toClassify > 0 && (
                <Link className="classify-link" href="/contributing/tasks/classify" prefetch={false}>
                  <span>{classificationCopy(interfaceLocale).title} · {toClassify}</span>
                  <span>{copy.viewList} <span aria-hidden="true">→</span></span>
                </Link>
              )}
            </section>
          );
        })}
      </div>
      <p className="contribution-task-note">{copy.examplesNote}</p>
    </ForestPageLayout>
  );
}
