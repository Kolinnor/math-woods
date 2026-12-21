import type { Route } from "next";
import Link from "next/link";
import { Sprout } from "lucide-react";
import { dailyContentProgress } from "@/lib/daily-content-task";
import { contributionTaskCopyKey, contributionTaskListHref } from "@/lib/contribution-tasks";
import { prisma } from "@/lib/db";
import { getTranslations } from "@/lib/i18n/server";

export async function DailyContribution() {
  const [day, t] = await Promise.all([dailyContentProgress(prisma), getTranslations()]);
  if (!day) return null;
  const copy = t.contributionTasks;
  const { task, done, total } = day;
  const current = copy.tasks[contributionTaskCopyKey(task)];
  return (
    <section className="daily-contribution">
      <div>
        <h2><Sprout size={18} aria-hidden="true" />{copy.daily}</h2>
        <strong>{current.title}</strong>
        <div className="daily-contribution-progress">
          <progress aria-label={current.title} value={done} max={total} />
          <span>{done} / {total}</span>
        </div>
      </div>
      {done === total ? <strong>{copy.complete}</strong> : (
        <Link className="button secondary" href={contributionTaskListHref(task) as Route} prefetch={false}>
          {copy.viewList}
        </Link>
      )}
    </section>
  );
}
