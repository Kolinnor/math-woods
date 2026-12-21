"use server";

import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireArticleAccess } from "@/lib/article-access";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { assertRateLimit } from "@/lib/rate-limit";
import { canUseModerationTools } from "@/lib/permissions";
import { acquireTransactionLock } from "@/lib/transaction-lock";
import { articleUrl, canWriteArticle, publicArticle, type ArticleText } from "@/lib/articles";
import { parseConceptCitations, submittedConceptCitations } from "@/lib/concept-citations";
import { validateConceptCitations } from "@/lib/concept-citations-db";
import { submittedAdditionalConceptSlugs } from "@/lib/additional-concept-links";
import { resolveAdditionalConceptLinks } from "@/lib/additional-concept-links-db";
import { linkedProblems } from "@/lib/article-structure";
import { CONTENT_LIMITS, boundedText } from "@/lib/content-limits";
import { renderMarkdownForContentLanguage } from "@/lib/translated-markdown";
import { parseDomainCode } from "@/lib/domains";
import { ensureSlug } from "@/lib/slug";

class ArticleError extends Error {}

function isId(id: number) {
  return Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
}

function draftMetadata(draft: Prisma.JsonValue | undefined) {
  return draft && typeof draft === "object" && !Array.isArray(draft) ? draft : {};
}

function submittedText(data: FormData, fr: boolean): ArticleText {
  let citations, topics;
  try {
    citations = submittedConceptCitations(data) ?? [];
    topics = submittedAdditionalConceptSlugs(data);
  } catch {
    throw new ArticleError(fr ? "Vérifiez les références et les concepts associés." : "Check the references and related concepts.");
  }
  const domainCodes = [...new Set(data.getAll("domains").map(parseDomainCode))];
  if (domainCodes.length > 3 || topics.length > 5) throw new ArticleError(fr
    ? "Choisissez au plus trois domaines et cinq concepts." : "Choose up to three domains and five concepts.");
  return {
    title: boundedText(data.get("title"), CONTENT_LIMITS.title, "Title"),
    summary: boundedText(data.get("summary"), 500, "Summary"),
    bodyMarkdown: boundedText(data.get("bodyMarkdown"), CONTENT_LIMITS.markdown, "Article"),
    prerequisites: boundedText(data.get("prerequisites"), CONTENT_LIMITS.longNote, "Prerequisites"),
    domainCodes, topics, citations
  };
}

export async function saveArticleAction(id: number | null, version: number, creationKey: string, originalId: number | null, data: FormData) {
  const user = await requireArticleAccess();
  await assertRateLimit(`article:save:${user.id}`, 30, 60_000);
  const fr = await getInterfaceLocale() === "fr";
  const intent = data.get("intent");
  const publish = intent === "publish";
  const fail = (error: string) => ({ error });
  const denied = fr ? "Vous ne pouvez pas modifier cette exploration." : "You cannot edit this exploration.";
  const conflict = fr ? "Le texte a changé ailleurs. Copiez vos modifications avant de recharger la page."
    : "The text changed elsewhere. Copy your edits before reloading the page.";
  if ((id !== null && (!isId(id) || !isId(version))) || (originalId !== null && !isId(originalId)) ||
      !["draft", "preview", "publish"].includes(String(intent)) || !/^[a-zA-Z0-9_-]{8,80}$/.test(creationKey)) return fail(denied);
  let target;
  try {
    const text = submittedText(data, fr);
    if (publish && (!text.title || !text.summary || !text.bodyMarkdown || !text.domainCodes.length)) {
      return fail(fr ? "Pour publier, indiquez un titre, un résumé, un texte et au moins un domaine."
        : "To publish, add a title, a summary, the article text and at least one subject.");
    }
    const slugs = publish ? linkedProblems(text.bodyMarkdown) : [];
    const key = id ? `article:${id}` : `article:new:${user.id}:${creationKey}`;
    target = await prisma.$transaction(async tx => {
      await acquireTransactionLock(tx, key);
      const current = id ? await tx.explorationArticle.findUnique({
        where: { id }, select: {
          authorId: true, language: true, slug: true, version: true, hiddenAt: true, publishedAt: true,
          revision: true, originalId: true, editors: { select: { id: true } }, draft: true, citations: true
        }
      }) : null;
      if (id !== null && (!current || current.hiddenAt || !canWriteArticle(user.id, current))) throw new ArticleError(denied);
      if (current && current.version !== version) throw new ArticleError(conflict);
      const owner = !current || current.authorId === user.id;
      if (publish && !owner) throw new ArticleError(denied);
      const sourceId = current ? current.originalId : originalId;
      const source = sourceId === null ? null : await tx.explorationArticle.findFirst({
        where: { id: sourceId, ...publicArticle, originalId: null },
        select: { id: true, translationGroupId: true, language: true, citations: true }
      });
      if (sourceId !== null && !source) throw new ArticleError(fr ? "La version originale est indisponible." : "The original is unavailable.");
      const language = source ? (source.language === "fr" ? "en" : "fr") : current?.language ?? data.get("language");
      if (language !== "fr" && language !== "en") throw new ArticleError(denied);
      const profiles = owner ? [...new Set(boundedText(data.get("editors"), 500, "Collaborators")
        .split(/[\s,;]+/).map(s => s.replace(/^@/, "").toLowerCase()).filter(Boolean))] : [];
      if (profiles.length > 8) throw new ArticleError(fr ? "Huit collaborateurs maximum." : "Up to eight collaborators.");
      const editors = !owner ? current!.editors : profiles.length ? await tx.user.findMany({
        where: { profileSlug: { in: profiles, mode: "insensitive" }, deletedAt: null, id: { not: user.id }, role: { in: ["ADMIN", "OWNER"] } },
        select: { id: true }
      }) : [];
      if (owner && editors.length !== profiles.length) throw new ArticleError(fr
        ? "Vérifiez les identifiants. Seuls les administrateurs peuvent collaborer pour le moment."
        : "Check the profile IDs. Only administrators can collaborate for now.");
      const previous = draftMetadata(current?.draft);
      if (text.citations.length) {
        try {
          // Non-moderators may preserve an existing library page link, including
          // when translating, but cannot select a new one through a hidden field.
          const known = [previous.citations, current?.citations, source?.citations]
            .flatMap(value => value ? parseConceptCitations(value) : []);
          const toValidate = text.citations.map(c => c.pageId && known.some(old =>
            old.citationKey === c.citationKey && old.referenceId === c.referenceId && old.pageId === c.pageId)
              ? { ...c, pageId: null } : c);
          await validateConceptCitations(tx, toValidate);
        } catch {
          throw new ArticleError(fr ? "Une référence est indisponible ou incomplète." : "A reference is unavailable or incomplete.");
        }
      }
      const snapshot = text as unknown as Prisma.InputJsonObject;
      // Granting edit access cannot put an article on someone else's profile.
      // Only a collaborator's own authenticated save can earn a credit.
      const writers = new Set(Array.isArray(previous.writers)
        ? previous.writers.filter((v): v is number => typeof v === "number") : []);
      if (!owner) writers.add(user.id);
      const draft = publish ? Prisma.DbNull : { ...snapshot, writers: [...writers] };
      const draftTitle = publish ? null : text.title;
      const article = current
        ? await tx.explorationArticle.update({
            where: { id: id!, version, hiddenAt: null }, data: {
              version: { increment: 1 }, draft, draftTitle, ...(owner ? { editors: { set: editors } } : {})
            }, select: { id: true, slug: true, language: true }
          })
        : await tx.explorationArticle.create({
            data: {
              // A provisional title can be private even after the article goes live.
              slug: publish ? ensureSlug(text.title, "exploration") + "-" + randomUUID().slice(0, 8) : randomUUID(),
              authorId: user.id, creationKey, language, originalId: source?.id,
              translationGroupId: source?.translationGroupId, editors: { connect: editors }, draft, draftTitle
            }, select: { id: true, slug: true, language: true }
          });
      if (publish) {
        const concepts = await resolveAdditionalConceptLinks(text.topics, language, tx);
        const problems = slugs.length ? await tx.problem.findMany({
          where: { status: "PUBLISHED", listed: true, OR: [{ slug: { in: slugs } }, { slugRedirects: { some: { sourceSlug: { in: slugs } } } }] },
          select: { translationGroupId: true }
        }) : [];
        const revision = (current?.revision ?? 0) + 1;
        await tx.explorationArticle.update({
          where: { id: article.id }, data: {
            title: text.title, summary: text.summary, bodyMarkdown: text.bodyMarkdown, prerequisites: text.prerequisites,
            domainCodes: text.domainCodes, citations: snapshot.citations!,
            contributors: { connect: [...writers].map(id => ({ id })) },
            conceptGroups: concepts.map(c => c.translationGroupId),
            problemGroups: [...new Set(problems.map(p => p.translationGroupId))],
            publishedAt: current?.publishedAt ?? new Date(), revision, reviewedById: null,
            revisions: { create: { version: revision, snapshot } }
          }
        });
      }
      return article;
    });
  } catch (e) {
    if (e instanceof ArticleError) return fail(e.message);
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === "P2025") return fail(conflict);
      if (e.code === "P2002") return fail(fr ? "Cette exploration ou sa traduction existe déjà. Consultez vos explorations."
        : "This exploration or its translation already exists. Check your explorations.");
    }
    console.error("Article save failed", e instanceof Error ? e.name : "Unknown error");
    return fail(fr ? "Enregistrement impossible. Vérifiez la longueur des champs et réessayez." : "Unable to save. Check the field lengths and retry.");
  }
  revalidatePath("/explorations", "layout");
  const path = "/explorations/" + target.slug;
  redirect((publish ? articleUrl(target) : intent === "preview" ? path + "/preview" : path + "/edit?saved=1") as never);
}

export async function reactToArticle(id: number, kind: "like" | "save", active: boolean) {
  const user = await requireArticleAccess();
  if (!isId(id) || !["like", "save"].includes(kind) || typeof active !== "boolean") return;
  await assertRateLimit("article:react:" + user.id, 60, 60_000);
  const change = active ? { connect: { id: user.id } } : { disconnect: { id: user.id } };
  await prisma.explorationArticle.update({
    where: { id, ...publicArticle, ...(kind === "like" ? { authorId: { not: user.id } } : {}) },
    data: kind === "like" ? { likedBy: change } : { savedBy: change }
  });
  revalidatePath("/explorations", "layout");
}

export async function reviewArticle(id: number, revision: number) {
  const user = await requireArticleAccess();
  if (!canUseModerationTools(user) || !Number.isSafeInteger(id) || !Number.isSafeInteger(revision)) return;
  await prisma.explorationArticle.updateMany({
    where: { id, revision, ...publicArticle, reviewedById: null, authorId: { not: user.id },
      editors: { none: { id: user.id } }, contributors: { none: { id: user.id } } },
    data: { reviewedById: user.id }
  });
  revalidatePath("/explorations", "layout");
}

export async function moderateArticle(id: number, hide: boolean) {
  const user = await requireArticleAccess();
  if (!canUseModerationTools(user) || !Number.isSafeInteger(id)) return;
  await prisma.explorationArticle.updateMany({
    where: { id, publishedAt: { not: null } }, data: { hiddenAt: hide ? new Date() : null }
  });
  revalidatePath("/explorations", "layout");
  if (hide) redirect("/explorations");
}

export async function addArticleComment(id: number, revision: number, data: FormData) {
  const user = await requireArticleAccess();
  await assertRateLimit("article:comment:" + user.id, 10, 60_000);
  const text = boundedText(data.get("comment"), CONTENT_LIMITS.discussionPost, "Comment");
  if (!text || !isId(id) || !isId(revision)) return;
  const entry = await prisma.explorationArticle.findUniqueOrThrow({
    where: { id, ...publicArticle, revision: { gte: revision } }, select: { language: true }
  });
  const bodyHtml = await renderMarkdownForContentLanguage(text, entry.language);
  await prisma.explorationComment.create({
    data: { articleId: id, revision, authorId: user.id, bodyHtml, correction: data.get("correction") === "on" }
  });
  revalidatePath("/explorations", "layout");
}

export async function deleteArticleComment(id: number) {
  const user = await requireArticleAccess();
  if (!Number.isSafeInteger(id)) return;
  await prisma.explorationComment.deleteMany({
    where: { id, article: publicArticle, ...(canUseModerationTools(user) ? {} : { authorId: user.id }) }
  });
  revalidatePath("/explorations", "layout");
}

export async function discardArticleDraft(id: number, version: number) {
  const user = await requireArticleAccess();
  if (!isId(id) || !isId(version)) return;
  const where = { id, version, authorId: user.id, hiddenAt: null, draft: { not: Prisma.DbNull } };
  await prisma.$transaction(async tx => {
    await acquireTransactionLock(tx, "article:" + id);
    await tx.explorationArticle.deleteMany({ where: { ...where, publishedAt: null } });
    await tx.explorationArticle.updateMany({
      where: { ...where, publishedAt: { not: null } },
      data: { draft: Prisma.DbNull, draftTitle: null, version: { increment: 1 } }
    });
  });
  revalidatePath("/explorations", "layout");
  redirect("/explorations?scope=mine");
}
