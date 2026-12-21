import { ConceptStatus, ProblemStatus, QualityStatus, type Prisma } from "@prisma/client";
import {
  CONTRIBUTION_TASK_KEYS,
  hasExamplesSection,
  translationSourcesMissingLanguage,
  type ContributionTaskKey
} from "@/lib/contribution-tasks";
import { prisma } from "@/lib/db";
import { otherDomainConceptWhere, otherDomainProblemWhere } from "@/lib/other-domain";

type Owner = { id: number; username: string; displayName: string | null; avatarUrl: string | null; avatarBackground: string | null };

export type ContributionTaskItem = {
  slug: string;
  title: string;
  language: string;
  /** Rendered statement, shown as a short preview in the task list. */
  bodyHtml: string;
  /** Where to work on the item. */
  href: string;
  owner: Owner | null;
};

const ownerSelect = { select: { id: true, username: true, displayName: true, avatarUrl: true, avatarBackground: true } } as const;

async function conceptItems(where: Prisma.ConceptWhereInput, path = (slug: string) => `/concepts/${slug}`) {
  const concepts = await prisma.concept.findMany({
    where: { status: { not: ConceptStatus.MISSING }, ...where },
    select: { slug: true, title: true, language: true, bodyHtml: true, createdBy: ownerSelect },
    orderBy: [{ title: "asc" }, { id: "asc" }]
  });
  return concepts.map(({ createdBy, ...concept }) => ({ ...concept, href: path(concept.slug), owner: createdBy }));
}

async function problemItems(where: Prisma.ProblemWhereInput, path = (slug: string) => `/problems/${slug}`) {
  const problems = await prisma.problem.findMany({
    where: { listed: true, status: ProblemStatus.PUBLISHED, ...where },
    select: { slug: true, title: true, language: true, bodyHtml: true, author: ownerSelect },
    orderBy: [{ title: "asc" }, { id: "asc" }]
  });
  return problems.map(({ author, ...problem }) => ({ ...problem, href: path(problem.slug), owner: author }));
}

/** Every page concerned by a content task, in the order shown on its list. */
export async function contributionTaskItems(task: ContributionTaskKey): Promise<ContributionTaskItem[]> {
  switch (task) {
    case "stub-concepts": return conceptItems({ status: ConceptStatus.STUB });
    case "usable-concepts": return conceptItems({ status: ConceptStatus.USABLE });
    case "edited-concepts": return conceptItems({ needsReviewAfterEdit: true });
    case "concepts-without-exercises": return conceptItems({ practiceExercises: { none: {} } });
    case "concepts-without-references": return conceptItems({ references: { none: {} } });
    case "concepts-other-domain": return conceptItems(otherDomainConceptWhere(), (slug) => `/concepts/${slug}/edit`);
    case "concepts-without-examples": {
      const concepts = await prisma.concept.findMany({
        where: { status: { not: ConceptStatus.MISSING } },
        select: { slug: true, title: true, language: true, bodyHtml: true, bodyMarkdown: true, createdBy: ownerSelect },
        orderBy: [{ title: "asc" }, { id: "asc" }]
      });
      return concepts
        .filter((concept) => !hasExamplesSection(concept.bodyMarkdown))
        .map(({ bodyMarkdown: _body, createdBy, ...concept }) => ({ ...concept, href: `/concepts/${concept.slug}`, owner: createdBy }));
    }
    case "unreviewed-problems": return problemItems({ qualityStatus: QualityStatus.UNREVIEWED });
    case "needs-work-problems": return problemItems({ qualityStatus: QualityStatus.NEEDS_WORK });
    case "exercises-without-concepts": return problemItems({ isExercise: true, conceptExerciseLinks: { none: {} } });
    case "problems-other-domain": return problemItems(otherDomainProblemWhere(), (slug) => `/problems/${slug}/edit`);
    case "problems-missing-fr":
    case "problems-missing-en":
    case "concepts-missing-fr":
    case "concepts-missing-en": {
      const kind = task.startsWith("problems-") ? "problems" : "concepts";
      const targetLanguage = task.endsWith("-fr") ? "fr" : "en";
      const pages = kind === "problems"
        ? (await prisma.problem.findMany({
            where: { listed: true, status: ProblemStatus.PUBLISHED },
            select: { slug: true, title: true, language: true, bodyHtml: true, translationGroupId: true, author: ownerSelect },
            orderBy: [{ title: "asc" }, { id: "asc" }]
          })).map(({ author, ...page }) => ({ ...page, owner: author }))
        : (await prisma.concept.findMany({
            where: { status: { not: ConceptStatus.MISSING } },
            select: { slug: true, title: true, language: true, bodyHtml: true, translationGroupId: true, createdBy: ownerSelect },
            orderBy: [{ title: "asc" }, { id: "asc" }]
          })).map(({ createdBy, ...page }) => ({ ...page, owner: createdBy }));
      return translationSourcesMissingLanguage(pages, targetLanguage).map(({ translationGroupId: _group, ...page }) => ({
        ...page,
        href: `/${kind}/${page.slug}/translate?language=${targetLanguage}&task=${task}`
      }));
    }
  }
}

/** Number of pages left for every content task. */
export async function contributionTaskRemaining() {
  const counts = await Promise.all(
    CONTRIBUTION_TASK_KEYS.map(async (task) => [task, (await contributionTaskItems(task)).length] as const)
  );
  return new Map<ContributionTaskKey, number>(counts);
}
