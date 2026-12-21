import type { ExplorationArticle, Prisma } from "@prisma/client";
import { canUseAdminTools, type PermissionUser } from "./permissions.ts";
import { parseConceptCitations } from "./concept-citations.ts";
import type { ProblemCitation } from "./problem-citations.ts";
import { parseAdditionalConceptSlugs } from "./additional-concept-links.ts";

// During the admin preview, "published" means visible to the admin audience only.
export function canAccessArticles(user: PermissionUser | null) {
  return Boolean(user && canUseAdminTools(user));
}

export type ArticleText = {
  title: string;
  summary: string;
  bodyMarkdown: string;
  prerequisites: string;
  domainCodes: string[];
  topics: string[];
  citations: ProblemCitation[];
};

export const emptyArticle: ArticleText = {
  title: "", summary: "", bodyMarkdown: "", prerequisites: "", domainCodes: [], topics: [], citations: []
};

export const publicArticle = { publishedAt: { not: null }, hiddenAt: null } satisfies Prisma.ExplorationArticleWhereInput;
export const articlePerson = { id: true, username: true, displayName: true, profileSlug: true, avatarUrl: true, avatarBackground: true } as const;
export const articleLink = { id: true, slug: true, title: true, language: true, translationGroupId: true, createdAt: true } as const;

export function articleAccess(userId: number) {
  return { OR: [{ authorId: userId }, { editors: { some: { id: userId } } }] };
}

export function canWriteArticle(userId: number, entry: { authorId: number; editors: { id: number }[] }) {
  return entry.authorId === userId || entry.editors.some(person => person.id === userId);
}

export function articleSnapshot(value: Prisma.JsonValue): ArticleText {
  if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("Missing article version");
  const { title, summary, bodyMarkdown, prerequisites, domainCodes, topics, citations } = value;
  if (typeof title !== "string" || typeof summary !== "string" || typeof bodyMarkdown !== "string" ||
      typeof prerequisites !== "string" || !Array.isArray(domainCodes) || !domainCodes.every(d => typeof d === "string")) {
    throw new Error("Invalid article version");
  }
  return { title, summary, bodyMarkdown, prerequisites, domainCodes, topics: parseAdditionalConceptSlugs(topics), citations: parseConceptCitations(citations) };
}

export function articleUrl(entry: Pick<ExplorationArticle, "slug" | "language">) {
  return `/explorations/${entry.slug}?viewLanguage=${entry.language}`;
}

export function articleDate(date: Date, fr: boolean) {
  return date.toLocaleDateString(fr ? "fr-FR" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
}
