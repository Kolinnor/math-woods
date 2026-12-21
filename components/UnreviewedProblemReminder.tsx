import Link from "next/link";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { dismissUnreviewedReminderAction } from "@/lib/actions/unreviewed-reminder-actions";

/** Light orange banner shown instead of the recommendation / in-progress panels. */
export function UnreviewedProblemReminder({
  problem,
  labels
}: {
  problem: { slug: string; title: string };
  labels: { before: string; after: string; dismiss: string };
}) {
  return (
    <div className="problems-shortcuts">
      <section className="unreviewed-problem-reminder" role="status">
        <p>
          {labels.before}
          <Link href={`/problems/${problem.slug}`}><AsyncMarkdownInline markdown={problem.title} /></Link>
          {labels.after}
        </p>
        <form action={dismissUnreviewedReminderAction}>
          <button type="submit" className="unreviewed-problem-reminder-dismiss">{labels.dismiss}</button>
        </form>
      </section>
    </div>
  );
}
