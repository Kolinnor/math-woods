import { Role, type ExplorationArticle, type Prisma } from "@prisma/client";
import { atArticlePage } from "./article-pages.ts";
import { canDowngradeConceptStatus, canReviewConcept, canUseAdminTools, hasTrustedPrivileges, type PermissionUser } from "./permissions.ts";
import { parseConceptCitations } from "./concept-citations.ts";
import type { ProblemCitation } from "./problem-citations.ts";
import { parseAdditionalConceptSlugs } from "./additional-concept-links.ts";
import { parseHikeSteps, type HikeStep } from "./hike.ts";

export function canAccessArticles(user: PermissionUser | null) {
  return Boolean(user && hasTrustedPrivileges(user.role));
}

// Invitations and notifications follow the same access rule as the reader.
export const articleAudience = {
  role: { in: Object.values(Role).filter(hasTrustedPrivileges) }, deletedAt: null
} satisfies Prisma.UserWhereInput;

export function articleEditorFilter(authorId: number) {
  return { ...articleAudience, id: { not: authorId } } satisfies Prisma.UserWhereInput;
}

export type ArticleText = {
  title: string;
  summary: string;
  thumbnail: string | null;
  bodyMarkdown: string;
  additionalPages: string[];
  // A hike has steps instead of pages: `bodyMarkdown` is then their joined text.
  steps: HikeStep[];
  prerequisites: string;
  domainCodes: string[];
  topics: string[];
  citations: ProblemCitation[];
};

export const emptyArticle: ArticleText = {
  title: "", summary: "", thumbnail: null, bodyMarkdown: "", additionalPages: [], steps: [], prerequisites: "", domainCodes: [], topics: [], citations: []
};

export const publicArticle = { publishedAt: { not: null }, hiddenAt: null } satisfies Prisma.ExplorationArticleWhereInput;
export const articlePerson = { id: true, username: true, displayName: true, profileSlug: true, avatarUrl: true, avatarBackground: true } as const;
export const articleLink = { id: true, slug: true, title: true, language: true, translationGroupId: true, createdAt: true } as const;

export function articleAccess(userId: number) {
  return { OR: [{ authorId: userId }, { editors: { some: { id: userId } } }] };
}

type ArticleAuthors = { authorId: number; editors: { id: number }[] };

export function canEditArticleDraft(userId: number, entry: ArticleAuthors) {
  return entry.authorId === userId || entry.editors.some(person => person.id === userId);
}

export function canWriteArticle(user: PermissionUser, entry: ArticleAuthors & { publishedAt: Date | null }) {
  return canAccessArticles(user) && (entry.publishedAt !== null || canEditArticleDraft(user.id, entry));
}

export function canDeleteArticle(user: PermissionUser, entry: { authorId: number }) {
  return canAccessArticles(user) && (entry.authorId === user.id || canUseAdminTools(user));
}

export function draftMetadata(draft: Prisma.JsonValue | undefined) {
  return draft && typeof draft === "object" && !Array.isArray(draft) ? draft : {};
}

type ReviewTarget = { authorId: number; editors: { id: number }[]; contributors: { id: number }[] };

export function canReviewArticle(user: PermissionUser, entry: ReviewTarget) {
  return canAccessArticles(user) && canReviewConcept(user, { createdById: entry.authorId }) &&
    !entry.editors.some(person => person.id === user.id) && !entry.contributors.some(person => person.id === user.id);
}

export function canReopenArticle(user: PermissionUser, entry: { authorId: number }) {
  return canAccessArticles(user) && canDowngradeConceptStatus(user, {
    createdById: entry.authorId, status: "REVIEWED"
  }, "USABLE");
}

export const latestArticleReview = { orderBy: { id: "desc" }, take: 1, select: { id: true } } as const;

export function articleSnapshot(value: Prisma.JsonValue): ArticleText {
  if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("Missing article version");
  const { title, summary, bodyMarkdown, additionalPages = [], steps = [], prerequisites, domainCodes, topics, citations } = value;
  if (typeof title !== "string" || typeof summary !== "string" || typeof bodyMarkdown !== "string" ||
      !Array.isArray(additionalPages) || !additionalPages.every(page => typeof page === "string") ||
      typeof prerequisites !== "string" || !Array.isArray(domainCodes) || !domainCodes.every(d => typeof d === "string")) {
    throw new Error("Invalid article version");
  }
  const thumbnail = typeof value.thumbnail === "string" && value.thumbnail.startsWith("data:image/webp;base64,")
    ? value.thumbnail : null;
  return { title, summary, thumbnail, bodyMarkdown, additionalPages, steps: parseHikeSteps(steps),
    prerequisites, domainCodes, topics: parseAdditionalConceptSlugs(topics), citations: parseConceptCitations(citations) };
}

export function articleUrl(entry: Pick<ExplorationArticle, "slug" | "language">, page = 1) {
  return atArticlePage(`/explorations/${entry.slug}?viewLanguage=${entry.language}`, page);
}

export function articleDate(date: Date, fr: boolean) {
  return date.toLocaleDateString(fr ? "fr-FR" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
}
