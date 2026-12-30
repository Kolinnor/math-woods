"use server";

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { articlePageNames, articlePageNumber, atArticlePage, submittedArticlePageNames, submittedArticlePages } from "@/lib/article-pages";
import { makeArticleThumbnail } from "@/lib/article-thumbnail";
import { requireArticleAccess } from "@/lib/article-access";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import type { FormFeedbackState } from "@/lib/form-feedback";
import { assertRateLimit, isRateLimitError } from "@/lib/rate-limit";
import { canUseAdminTools } from "@/lib/permissions";
import { acquireTransactionLock } from "@/lib/transaction-lock";
import {
  articleEditorFilter, articleSnapshot, articleUrl, canDeleteArticle, canEditArticleDraft, canReopenArticle, canReviewArticle, canWriteArticle, draftMetadata,
  latestArticleReview, publicArticle, type ArticleText
} from "@/lib/articles";
import {
  articleNoticeFields, clearArticleNotices, notifyArticle, notifyArticleSave, updateArticleLikeNotice
} from "@/lib/article-notifications";
import { parseConceptCitations, submittedConceptCitations } from "@/lib/concept-citations";
import { validateConceptCitations } from "@/lib/concept-citations-db";
import { submittedAdditionalConceptSlugs } from "@/lib/additional-concept-links";
import { resolveAdditionalConceptLinks } from "@/lib/additional-concept-links-db";
import { linkedProblems } from "@/lib/article-structure";
import { CONTENT_LIMITS, boundedText } from "@/lib/content-limits";
import { renderMarkdownForContentLanguage } from "@/lib/translated-markdown";
import { parseDomainCode } from "@/lib/domains";
import { ensureSlug } from "@/lib/slug";
import { MAX_HIKE_STEPS, isHikeStepId, parseHikeSteps, stepsToMarkdown, type HikeStep } from "@/lib/hike";

class ArticleError extends Error {}

function isId(id: number) {
  return Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
}

function submittedSteps(data: FormData, fr: boolean): HikeStep[] {
  const ids = data.getAll("stepId"), titles = data.getAll("stepTitle"), bodies = data.getAll("stepBody"),
    parents = data.getAll("stepParent"), joins = data.getAll("stepJoins");
  if (ids.length > MAX_HIKE_STEPS) throw new ArticleError(fr
    ? `Une randonnée compte au plus ${MAX_HIKE_STEPS} étapes.` : `A hike has at most ${MAX_HIKE_STEPS} steps.`);
  try {
    if (!ids.length) throw new Error("No steps");
    if ([titles, bodies, parents, joins].some(values => values.length !== ids.length)) throw new Error("Incomplete steps");
    return parseHikeSteps(ids.map((id, i) => ({
      id, parentId: parents[i] || null, joins: String(joins[i]).split(" ").filter(Boolean),
      title: boundedText(titles[i], CONTENT_LIMITS.title, "Step title"),
      bodyMarkdown: boundedText(bodies[i], CONTENT_LIMITS.markdown, "Step"), difficulty: data.get("stepDifficulty-" + id)
    })));
  } catch {
    throw new ArticleError(fr ? "Vérifiez les étapes de la randonnée." : "Check the steps of the hike.");
  }
}

function submittedText(data: FormData, fr: boolean, pages: string[], steps: HikeStep[]): Omit<ArticleText, "thumbnail"> {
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
    bodyMarkdown: pages[0], additionalPages: pages.slice(1), steps,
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
  const direct = data.get("direct") === "1";
  const fail = (error: string) => ({ error });
  const denied = fr ? "Vous ne pouvez pas modifier cette exploration." : "You cannot edit this exploration.";
  const conflict = fr ? "Le texte a changé ailleurs. Copiez vos modifications avant de recharger la page."
    : "The text changed elsewhere. Copy your edits before reloading the page.";
  if ((id !== null && (!isId(id) || !isId(version))) || (originalId !== null && !isId(originalId)) ||
      !["draft", "preview", "publish"].includes(String(intent)) || !/^[a-zA-Z0-9_-]{8,80}$/.test(creationKey)) return fail(denied);
  const hike = data.get("format") === "hike";
  const checkExistingHike = hike && !canUseAdminTools(user);
  const hikeDenied = fr ? "Seuls les administrateurs peuvent créer une randonnée."
    : "Only administrators can create a hike.";
  if (checkExistingHike && id === null) return fail(hikeDenied);
  let pages, steps: HikeStep[] = [], pageNames: string[] = [];
  try {
    if (hike) {
      steps = submittedSteps(data, fr);
      pages = [boundedText(stepsToMarkdown(steps), CONTENT_LIMITS.article, "Article")];
    } else {
      pages = submittedArticlePages(data, publish, fr);
      pageNames = submittedArticlePageNames(data, pages.length, fr);
    }
  } catch (error) {
    if (error instanceof Error) return fail(error.message);
    throw error;
  }
  const page = articlePageNumber(data.get("activePage"), pages.length);
  let target;
  try {
    const fields = submittedText(data, fr, pages, steps);
    const incomplete = publish ? steps.findIndex(step => !step.title || !step.bodyMarkdown) + 1 : 0;
    if (incomplete) {
      return fail(fr ? `Pour publier, donnez un titre et un texte à l’étape ${incomplete}.`
        : `To publish, give step ${incomplete} a title and some text.`);
    }
    if (publish && (!fields.title || !fields.summary || !fields.bodyMarkdown || !fields.domainCodes.length)) {
      return fail(fr ? "Pour publier, indiquez un titre, un résumé, un texte et au moins un domaine."
        : "To publish, add a title, a summary, the article text and at least one subject.");
    }
    const file = data.get("thumbnailFile");
    let replacement: string | null | undefined;
    if (file instanceof File && file.size) {
      try {
        replacement = await makeArticleThumbnail(file);
      } catch {
        return fail(fr ? "Image illisible ou trop grande. Choisissez un fichier JPEG, PNG, WebP ou AVIF de 5 Mo maximum."
          : "Invalid or oversized image. Choose a JPEG, PNG, WebP or AVIF file up to 5 MB.");
      }
    } else if (data.get("removeThumbnail") === "1") {
      replacement = null;
    }
    const slugs = publish ? [...new Set(pages.flatMap(linkedProblems))] : [];
    const key = id ? `article:${id}` : `article:new:${user.id}:${creationKey}`;
    target = await prisma.$transaction(async tx => {
      await acquireTransactionLock(tx, key);
      const current = id ? await tx.explorationArticle.findUnique({
        where: { id }, select: {
          id: true, authorId: true, language: true, slug: true, version: true, hiddenAt: true, publishedAt: true,
          revision: true, originalId: true, thumbnail: true, draftThumbnail: true, editors: { select: { id: true } }, draft: true, citations: true
        }
      }) : null;
      if (id !== null && (!current || current.hiddenAt || !canWriteArticle(user, current))) throw new ArticleError(denied);
      if (current && current.version !== version) throw new ArticleError(conflict);
      const owner = !current || current.authorId === user.id;
      // Outside the private draft, a trusted user can only publish a revision
      // of an already visible article. Never take private fields from the form.
      if (direct) {
        if (!publish || !current?.publishedAt || owner) throw new ArticleError(denied);
      } else if (current && (!canEditArticleDraft(user.id, current) || (publish && !owner))) {
        throw new ArticleError(denied);
      }
      // Only a published hike can be revised as a hike by a non-admin.
      // For draft saves and previews, use the existing draft when available.
      const needsBaseline = checkExistingHike || !owner;
      let baseline = needsBaseline && !publish ? current?.draft : null;
      if (needsBaseline && !baseline && current?.publishedAt) {
        const revision = await tx.explorationArticleRevision.findUniqueOrThrow({
          where: { articleId_version: { articleId: current.id, version: current.revision } }, select: { snapshot: true }
        });
        baseline = revision.snapshot;
      }
      const previousText = baseline ? articleSnapshot(baseline) : null;
      if (checkExistingHike && !previousText?.steps.length) throw new ArticleError(hikeDenied);
      const previous = draftMetadata(direct ? null : current?.draft);
      if (publish && previous.outdated && data.get("overwrite") !== "on") throw new ArticleError(fr
        ? "Vérifiez la version publiée avant de la remplacer par ce brouillon."
        : "Check the published version before replacing it with this draft.");
      const sourceId = current ? current.originalId : originalId;
      const source = sourceId === null ? null : await tx.explorationArticle.findFirst({
        where: { id: sourceId, ...publicArticle, originalId: null },
        select: { id: true, authorId: true, translationGroupId: true, language: true, citations: true, thumbnail: true }
      });
      if (sourceId !== null && !source) throw new ArticleError(fr ? "La version originale est indisponible." : "The original is unavailable.");
      // Only a new translation inherits the original's published image. An
      // explicit removal on a shared draft must survive the next editor's save.
      const existing = current ? (current.draft && !direct ? current.draftThumbnail : current.thumbnail) : source?.thumbnail ?? null;
      const text: ArticleText = { ...fields, thumbnail: replacement === undefined ? existing : replacement };
      const language = source ? (source.language === "fr" ? "en" : "fr") : current?.language ?? data.get("language");
      if (language !== "fr" && language !== "en") throw new ArticleError(denied);
      const profiles = owner ? [...new Set(boundedText(data.get("editors"), 500, "Collaborators")
        .split(/[\s,;]+/).map(s => s.replace(/^@/, "").toLowerCase()).filter(Boolean))] : [];
      if (profiles.length > CONTENT_LIMITS.articleEditors) throw new ArticleError(fr ? "Huit collaborateurs maximum." : "Up to eight collaborators.");
      const editors = !owner ? current!.editors : profiles.length ? await tx.user.findMany({
        where: { ...articleEditorFilter(user.id), profileSlug: { in: profiles, mode: "insensitive" } },
        select: { id: true }
      }) : [];
      if (owner && editors.length !== profiles.length) throw new ArticleError(fr
        ? "Vérifiez les identifiants. Seuls les utilisateurs de confiance peuvent collaborer."
        : "Check the profile IDs. Only trusted users can collaborate.");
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
      const snapshot = { ...text, ...(pageNames.length ? { pageNames } : {}) } as unknown as Prisma.InputJsonObject;
      // Granting edit access cannot put an article on someone else's profile.
      // Only a collaborator's own authenticated save can earn a credit.
      const writers = new Set(Array.isArray(previous.writers)
        ? previous.writers.filter((v): v is number => typeof v === "number") : []);
      let changedByEditor = false;
      if (!owner && current) {
        // Opening a preview saves the form, even when the editor changed nothing.
        changedByEditor = !isDeepStrictEqual(previousText, text);
        // A rename alone can be saved but doesn't grant a writing credit.
        if (direct && !changedByEditor && isDeepStrictEqual(pageNames,
          articlePageNames(draftMetadata(baseline).pageNames, pages.length))) throw new ArticleError(fr
          ? "Aucune modification à publier." : "There are no changes to publish.");
        if (changedByEditor) writers.add(user.id);
      }
      const draft = publish ? Prisma.DbNull : { ...snapshot, writers: [...writers], ...(previous.outdated && { outdated: true }) };
      const draftTitle = publish ? null : text.title;
      const draftThumbnail = publish ? null : text.thumbnail;
      // Preserve an independent draft and warn its author before a later publication.
      const draftChanges = direct
        ? (current?.draft ? { draft: { ...draftMetadata(current.draft), outdated: true } as Prisma.InputJsonObject } : {})
        : { draft, draftTitle, draftThumbnail };
      const article = current
        ? await tx.explorationArticle.update({
            where: { id: id!, version, hiddenAt: null }, data: {
              version: { increment: 1 }, ...draftChanges, ...(owner ? { editors: { set: editors } } : {})
            }, select: articleNoticeFields
          })
        : await tx.explorationArticle.create({
            data: {
              // A provisional title can be private even after the article goes live.
              slug: publish ? ensureSlug(text.title, "exploration") + "-" + randomUUID().slice(0, 8) : randomUUID(),
              authorId: user.id, creationKey, language, originalId: source?.id,
              translationGroupId: source?.translationGroupId, editors: { connect: editors }, draft, draftTitle, draftThumbnail
            }, select: articleNoticeFields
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
            title: text.title, summary: text.summary, thumbnail: text.thumbnail,
            bodyMarkdown: pages.join("\n\n"), prerequisites: text.prerequisites,
            domainCodes: text.domainCodes, citations: snapshot.citations!,
            contributors: { connect: [...writers].map(id => ({ id })) },
            conceptGroups: concepts.map(c => c.translationGroupId),
            problemGroups: [...new Set(problems.map(p => p.translationGroupId))],
            // Ordinary edits keep the review status, as on concept pages.
            publishedAt: current?.publishedAt ?? new Date(), revision,
            revisions: { create: { version: revision, snapshot } }
          }
        });
      }
      await notifyArticleSave(tx, publish ? { ...article, title: text.title } : article, user.id, {
        editors: editors.map(e => e.id), previousEditors: current?.editors.map(e => e.id) ?? [],
        writers, publish, firstPublication: !current?.publishedAt, originalAuthorId: source?.authorId, changedByEditor
      });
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
  const path = "/explorations/" + target.slug;
  const href = publish ? articleUrl(target) : intent === "preview" ? path + "/preview" : path + "/edit?saved=1";
  const destination = atArticlePage(href, page);
  // A stale tab cannot render the new build's components. Only once the
  // transaction has committed, return a plain URL for a fresh GET. Invalidating
  // the route here would also stream the incompatible component tree.
  const editorBuild = data.get("editorBuild");
  if (!publish && editorBuild && editorBuild !== process.env.MATH_WOODS_BUILD) {
    return { reload: destination };
  }
  revalidatePath("/explorations", "layout");
  redirect(destination as never);
}

export async function reactToArticle(id: number, kind: "like" | "save", active: boolean) {
  const user = await requireArticleAccess();
  if (!isId(id) || !["like", "save"].includes(kind) || typeof active !== "boolean") return;
  await assertRateLimit("article:react:" + user.id, 60, 60_000);
  const change = active ? { connect: { id: user.id } } : { disconnect: { id: user.id } };
  if (kind === "save") {
    await prisma.explorationArticle.update({ where: { id, ...publicArticle }, data: { savedBy: change } });
  } else {
    await prisma.$transaction(async tx => {
      await acquireTransactionLock(tx, "article:" + id);
      const article = await tx.explorationArticle.findFirst({
        where: { id, ...publicArticle, authorId: { not: user.id } },
        select: { ...articleNoticeFields, likedBy: { where: { id: user.id }, select: { id: true } } }
      });
      if (!article || Boolean(article.likedBy.length) === active) return;
      await tx.explorationArticle.update({ where: { id }, data: { likedBy: change } });
      await updateArticleLikeNotice(tx, article, user.id, active);
    });
  }
  revalidatePath("/explorations", "layout");
}

export async function saveHikeProgress(id: number, stepId: string | null, completedStepIds: string[]) {
  const user = await requireArticleAccess();
  if (!isId(id) || (stepId !== null && !isHikeStepId(stepId)) || !Array.isArray(completedStepIds) ||
      completedStepIds.length > MAX_HIKE_STEPS + 1 || !completedStepIds.every(isHikeStepId)) throw new Error("Invalid progress");
  await assertRateLimit("article:progress:" + user.id, 120, 60_000);
  await prisma.explorationArticle.findFirstOrThrow({ where: { id, ...publicArticle }, select: { id: true } });
  const progress = { stepId, completedStepIds: [...new Set(completedStepIds)] };
  await prisma.explorationProgress.upsert({
    where: { userId_articleId: { userId: user.id, articleId: id } },
    create: { userId: user.id, articleId: id, ...progress }, update: progress
  });
  revalidatePath("/explorations", "layout");
}

export async function restartHike(id: number) {
  const user = await requireArticleAccess();
  if (!isId(id)) return;
  await prisma.explorationProgress.deleteMany({ where: { userId: user.id, articleId: id } });
  revalidatePath("/explorations", "layout");
}

export async function setArticleReview(
  id: number, revision: number, lastEventId: number | null, reviewed: boolean,
  _state: FormFeedbackState, data: FormData
): Promise<FormFeedbackState> {
  const user = await requireArticleAccess();
  const fr = await getInterfaceLocale() === "fr";
  const unavailable = fr ? "Cette action n’est plus disponible. Actualisez la page."
    : "This action is no longer available. Refresh the page.";
  if (!isId(id) || !isId(revision) || (lastEventId !== null && !isId(lastEventId)) || typeof reviewed !== "boolean") {
    return { error: unavailable };
  }
  const reason = reviewed ? null : String(data.get("reason") ?? "").trim();
  if (!reviewed && (data.get("status") !== "USABLE" || !reason || reason.length > CONTENT_LIMITS.shortText)) {
    return { error: fr ? "Indiquez une raison de 240 caractères maximum." : "Give a reason of up to 240 characters." };
  }
  try {
    await assertRateLimit(`article:${reviewed ? "review" : "downgrade"}:${user.id}`, reviewed ? 30 : 20, 60_000);
    await prisma.$transaction(async tx => {
      await acquireTransactionLock(tx, "article:" + id);
      const article = await tx.explorationArticle.findFirst({
        where: { id, revision, ...publicArticle },
        select: {
          ...articleNoticeFields, reviewedById: true,
          editors: { select: { id: true } }, contributors: { select: { id: true } },
          revisions: { where: { version: revision }, select: { reviewEvents: latestArticleReview } }
        }
      });
      if (!article || !(reviewed ? canReviewArticle(user, article) : canReopenArticle(user, article))) {
        throw new ArticleError(unavailable);
      }
      if (Boolean(article.reviewedById) === reviewed) return;
      // A stale tab must not undo a later decision, even on the same publication.
      if ((article.revisions[0].reviewEvents[0]?.id ?? null) !== lastEventId) throw new ArticleError(unavailable);
      await tx.explorationArticle.update({
        where: { id }, data: { reviewedById: reviewed ? user.id : null }
      });
      await tx.explorationArticleReviewEvent.create({
        data: { articleId: id, version: revision, actorId: user.id, reviewed, reason }
      });
      if (reviewed) {
        await clearArticleNotices(tx, id, "reopened");
        await notifyArticle(tx, article, user.id, "review", [article.authorId]);
      } else {
        await clearArticleNotices(tx, id, "review");
        await notifyArticle(tx, article, user.id, "reopened",
          [article.authorId, article.reviewedById!, ...article.editors.map(person => person.id)], { version: revision });
      }
    });
  } catch (error) {
    if (error instanceof ArticleError) return { error: error.message };
    if (isRateLimitError(error)) return { error: fr
      ? "Trop de changements de statut. Patientez un instant puis réessayez."
      : "Too many status changes. Wait a moment and try again." };
    throw error;
  }
  revalidatePath("/explorations", "layout");
  return { error: "" };
}

export async function moderateArticle(id: number, hide: boolean) {
  const user = await requireArticleAccess();
  if (!canUseAdminTools(user) || !isId(id) || typeof hide !== "boolean") return;
  await prisma.$transaction(async tx => {
    await acquireTransactionLock(tx, "article:" + id);
    const [article] = await tx.explorationArticle.updateManyAndReturn({
      where: { id, publishedAt: { not: null }, hiddenAt: hide ? null : { not: null } },
      data: { hiddenAt: hide ? new Date() : null }, select: articleNoticeFields
    });
    if (!article) return;
    await clearArticleNotices(tx, id);
    await notifyArticle(tx, article, user.id, hide ? "hidden" : "restored", [article.authorId]);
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
  await prisma.$transaction(async tx => {
    await acquireTransactionLock(tx, "article:" + id);
    const article = await tx.explorationArticle.findFirst({
      where: { id, ...publicArticle, revision: { gte: revision } },
      select: { ...articleNoticeFields, editors: { select: { id: true } } }
    });
    if (!article) return;
    const correction = data.get("correction") === "on", stepId = data.get("stepId");
    const comment = await tx.explorationComment.create({
      data: { articleId: id, revision, authorId: user.id, bodyHtml, correction, stepId: isHikeStepId(stepId) ? stepId : null }, select: { id: true }
    });
    await notifyArticle(tx, article, user.id, correction ? "correction" : "comment",
      [article.authorId, ...article.editors.map(editor => editor.id)], { commentId: comment.id });
  });
  revalidatePath("/explorations", "layout");
}

export async function deleteArticleComment(id: number) {
  const user = await requireArticleAccess();
  if (!Number.isSafeInteger(id)) return;
  await prisma.$transaction(async tx => {
    const comment = await tx.explorationComment.findUnique({ where: { id }, select: { articleId: true } });
    if (!comment) return;
    await acquireTransactionLock(tx, "article:" + comment.articleId);
    const removed = await tx.explorationComment.deleteMany({
      where: { id, article: publicArticle, ...(canUseAdminTools(user) ? {} : { authorId: user.id }) }
    });
    if (removed.count) await tx.notification.deleteMany({
      where: { type: "ARTICLE_COMMENTED", href: { endsWith: "#comment-" + id } }
    });
  });
  revalidatePath("/explorations", "layout");
}

export async function deleteArticle(id: number, version: number): Promise<FormFeedbackState> {
  const user = await requireArticleAccess();
  const fr = await getInterfaceLocale() === "fr";
  const unavailable = { error: fr ? "Suppression impossible. Actualisez la page et vérifiez la version."
    : "Unable to delete. Refresh the page and check the version." };
  if (!isId(id) || !isId(version)) return unavailable;
  try {
    await prisma.$transaction(async tx => {
      await acquireTransactionLock(tx, "article:" + id);
      const entry = await tx.explorationArticle.findFirst({
        where: { id, version, publishedAt: { not: null } },
        select: { authorId: true, hiddenAt: true, translations: { select: { id: true } } }
      });
      if (!entry || !canDeleteArticle(user, entry) || (entry.hiddenAt && !canUseAdminTools(user))) {
        throw new ArticleError(unavailable.error);
      }
      // Each translation, including an unpublished draft, becomes independent.
      for (const translation of entry.translations) {
        await tx.explorationArticle.update({
          where: { id: translation.id, originalId: id },
          data: { originalId: null, translationGroupId: randomUUID(), version: { increment: 1 } }
        });
      }
      await tx.explorationArticle.delete({ where: { id, version } });
      await clearArticleNotices(tx, id);
    });
  } catch (error) {
    if (error instanceof ArticleError || (error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2025", "P2003"].includes(error.code))) return unavailable;
    throw error;
  }
  revalidatePath("/explorations", "layout");
  redirect("/explorations");
}

export async function discardArticleDraft(id: number, version: number) {
  const user = await requireArticleAccess();
  if (!isId(id) || !isId(version)) return;
  const where = { id, version, authorId: user.id, hiddenAt: null, draft: { not: Prisma.DbNull } };
  await prisma.$transaction(async tx => {
    await acquireTransactionLock(tx, "article:" + id);
    const deleted = await tx.explorationArticle.deleteMany({ where: { ...where, publishedAt: null } });
    if (deleted.count) return clearArticleNotices(tx, id);
    const discarded = await tx.explorationArticle.updateMany({
      where: { ...where, publishedAt: { not: null } },
      data: { draft: Prisma.DbNull, draftTitle: null, draftThumbnail: null, version: { increment: 1 } }
    });
    if (discarded.count) await clearArticleNotices(tx, id, "draft");
  });
  revalidatePath("/explorations", "layout");
  redirect("/explorations?scope=mine");
}
