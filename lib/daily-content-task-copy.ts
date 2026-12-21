import { CONTRIBUTION_TASK_KEYS, contributionTaskCopyKey, type ContributionTaskKey } from "./contribution-tasks.ts";
import { en } from "./i18n/dictionaries/en.ts";
import { fr } from "./i18n/dictionaries/fr.ts";

export function dailyContentTaskHref(task: ContributionTaskKey) {
  return `/contributing/tasks/list?task=${task}`;
}

/** The daily content task suggested to trusted users, in English (stored) or French (displayed). */
export function dailyContentTaskCopy(task: ContributionTaskKey, remaining: number, locale: "fr" | "en") {
  const key = contributionTaskCopyKey(task);
  if (locale === "fr") {
    const title = (fr.contributionTasks.tasks as Partial<typeof en.contributionTasks.tasks>)[key]?.title ?? en.contributionTasks.tasks[key].title;
    return {
      title: `Tâche du jour : ${title}`,
      body: `Il reste ${remaining} tâche${remaining > 1 ? "s" : ""} à traiter`
    };
  }
  return {
    title: `Today’s task: ${en.contributionTasks.tasks[key].title}`,
    body: `${remaining} task${remaining === 1 ? "" : "s"} left to handle`
  };
}

/** French copy of a stored notification, read back from its English title and count. */
export function localizeDailyContentTask(notification: { title: string; body: string }) {
  const task = CONTRIBUTION_TASK_KEYS.find((key) => notification.title === dailyContentTaskCopy(key, 0, "en").title);
  const remaining = Number(notification.body.match(/^(\d+) (?:tasks?|pages?)\b/)?.[1] ?? 0);
  return task ? dailyContentTaskCopy(task, remaining, "fr") : null;
}

/** Same task for everyone on a given day, cycling through the tasks that still have work. */
export function pickDailyContentTask(remaining: ReadonlyMap<ContributionTaskKey, number>, order: readonly ContributionTaskKey[], dayNumber: number) {
  const open = order.filter((task) => (remaining.get(task) ?? 0) > 0);
  return open.length ? open[((dayNumber % open.length) + open.length) % open.length] : null;
}
