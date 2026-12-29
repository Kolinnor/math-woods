import { ReferenceContributors } from "@/components/library/ReferenceContributors";
import type { ContributorUser } from "@/lib/reference-contributors";

export function LibraryAttribution({ creator, lastEditor, reviewer, locale }: {
  creator: ContributorUser | null;
  lastEditor?: ContributorUser | null;
  reviewer: ContributorUser | null;
  locale: "en" | "fr";
}) {
  // New biographies also record their creator as the last editor.
  const contributions = [];
  if (lastEditor && lastEditor.id !== creator?.id) {
    contributions.push({ user: lastEditor, edited: true, reviewed: false });
  }
  if (reviewer) contributions.push({ user: reviewer, edited: false, reviewed: true });
  return <ReferenceContributors creator={creator} contributions={contributions} locale={locale} />;
}
