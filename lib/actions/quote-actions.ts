"use server";

import { Prisma, QuoteAttribution } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireModerator } from "@/lib/auth";
import { prisma } from "@/lib/db";
import type { FormFeedbackState } from "@/lib/form-feedback";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { localizedTranslation } from "@/lib/library-queries";
import { renderMarkdownForContentLanguage } from "@/lib/translated-markdown";
import { canUseAdminTools } from "@/lib/permissions";
import { assertRateLimit, isRateLimitError } from "@/lib/rate-limit";
import { quoteHref } from "@/lib/quote-links";
import { uniqueSlug } from "@/lib/unique-slug";
import { visibleProblemWhere } from "@/lib/problem-visibility";

class QuoteValidation extends Error {}

function relatedSlugs(input: string, type: "problems" | "concepts") {
  return [...new Set(input.split(/[\s,;]+/).filter(Boolean).map(item =>
    item.replace(/^https?:\/\/[^/]+/i, "").replace(new RegExp("^/?" + type + "/"), "")
      .split(/[?#]/)[0].replace(/\/$/, "")
  ))];
}

export async function saveQuoteAction(
  editId: number | null, translationOf: number | null, filters: string, _state: FormFeedbackState, data: FormData
): Promise<FormFeedbackState> {
  const user = await requireModerator();
  const admin = canUseAdminTools(user);
  const fr = await getInterfaceLocale() === "fr";
  const missing = fr ? "Cette fiche a changé. Rechargez-la avant de réessayer." : "This entry changed. Reload it before trying again.";
  const invalid = fr ? "Vérifiez les champs de la citation." : "Check the quotation fields.";
  const field = (name: string, limit: number) => {
    const value = String(data.get(name) ?? "").trim();
    if (value.length > limit) throw new QuoteValidation(invalid);
    return value;
  };
  const id = (name: string) => {
    const value = field(name, 10);
    if (!value) return null;
    if (!/^[1-9]\d*$/.test(value) || Number(value) > 2147483647) throw new QuoteValidation(invalid);
    return Number(value);
  };

  let slug: string;
  try {
    await assertRateLimit("quote:" + user.id, 12, 60_000);
    const text = field("text", 1200);
    const language = field("language", 8);
    const attribution = field("attribution", 24) as QuoteAttribution;
    if (!text || !["fr", "en"].includes(language) || !Object.values(QuoteAttribution).includes(attribution) || (editId && translationOf)) {
      throw new QuoteValidation(invalid);
    }
    const mathematicianId = attribution === "ANONYMOUS" ? null : id("mathematicianId");
    const referenceId = id("referenceId");
    const noteMarkdown = field("noteMarkdown", 4000) || null;
    const noteHtml = noteMarkdown ? await renderMarkdownForContentLanguage(noteMarkdown, language) : null;
    const problemSlugs = relatedSlugs(field("problemSlugs", 4000), "problems");
    const conceptSlugs = relatedSlugs(field("conceptSlugs", 4000), "concepts");
    const newSlug = editId ? null : await uniqueSlug("quote", [field("attributedTo", 160), text].filter(Boolean).join(" "));

    slug = await prisma.$transaction(async tx => {
      const current = editId ? await tx.quote.findUnique({ where: { id: editId } }) : null;
      if (editId && (!current || current.archivedAt || current.language !== language ||
        current.updatedAt.toISOString() !== field("version", 40))) throw new QuoteValidation(missing);
      const source = translationOf ? await tx.quote.findFirst({
        where: { id: translationOf, archivedAt: null },
        select: { translationGroupId: true, language: true }
      }) : null;
      if (translationOf && (!source || source.language === language)) throw new QuoteValidation(missing);

      const person = mathematicianId ? await tx.mathematician.findFirst({
        where: { id: mathematicianId, status: "PUBLISHED" },
        select: { name: true, translations: { select: { displayName: true, language: true } } }
      }) : null;
      const reference = referenceId ? await tx.libraryReference.findFirst({
        where: { id: referenceId, status: "PUBLISHED", searchable: true, mergedIntoId: null },
        select: { canonicalTitle: true, translations: { select: { displayTitle: true, language: true } } }
      }) : null;
      if ((mathematicianId && !person) || (referenceId && !reference)) throw new QuoteValidation(missing);
      const attributedTo = attribution === "ANONYMOUS" ? null : person
        ? localizedTranslation(person.translations, language)?.displayName || person.name
        : field("attributedTo", 160) || null;
      if (!attributedTo && attribution !== "ANONYMOUS" && attribution !== "ATTRIBUTED") {
        throw new QuoteValidation(fr ? "Précisez l’auteur ou choisissez « Anonyme »." : "Enter an author or choose Anonymous.");
      }
      const provenance = reference
        ? localizedTranslation(reference.translations, language)?.displayTitle || reference.canonicalTitle
        : field("provenance", 240) || "Unknown";
      const problems = problemSlugs.length ? await tx.problem.findMany({
        where: { slug: { in: problemSlugs }, status: "PUBLISHED", listed: true, ...visibleProblemWhere(user) },
        select: { id: true }
      }) : [];
      const concepts = conceptSlugs.length ? await tx.concept.findMany({
        where: { slug: { in: conceptSlugs }, canAppearInConceptBrowser: true }, select: { id: true }
      }) : [];
      if (problems.length !== problemSlugs.length || concepts.length !== conceptSlugs.length) {
        throw new QuoteValidation(fr ? "Vérifiez les liens des problèmes et concepts associés." : "Check the linked problems and concepts.");
      }
      const content = {
        text, attributedTo, attribution, mathematicianId, referenceId, provenance, noteMarkdown,
        passage: field("passage", 240) || null, dateLabel: field("dateLabel", 80) || null,
        provenanceDetails: field("provenanceDetails", 4000) || null
      };
      const unchanged = current && (Object.keys(content) as (keyof typeof content)[]).every(key => content[key] === current[key]);
      const homeEligible = admin ? data.get("homeEligible") === "on" : Boolean(unchanged && current?.homeEligible);
      const values = { ...content, language, homeEligible, noteHtml };
      const linkProblems = problems.map(p => ({ problemId: p.id }));
      const linkConcepts = concepts.map(c => ({ conceptId: c.id }));
      if (current) {
        const updated = await tx.quote.updateMany({
          where: { id: current.id, updatedAt: current.updatedAt, archivedAt: null }, data: values
        });
        if (!updated.count) throw new QuoteValidation(missing);
        await tx.quote.update({ where: { id: current.id }, data: {
          relatedProblems: { deleteMany: {}, create: linkProblems },
          relatedConcepts: { deleteMany: {}, create: linkConcepts }
        } });
        return current.slug;
      }
      const created = await tx.quote.create({ data: {
        ...values, slug: newSlug!, contributorId: user.id, translationGroupId: source?.translationGroupId,
        relatedProblems: { create: linkProblems }, relatedConcepts: { create: linkConcepts }
      } });
      return created.slug;
    });
  } catch (error) {
    if (isRateLimitError(error)) return { error: fr ? "Patientez un instant avant de réessayer." : "Wait a moment and try again." };
    if (error instanceof QuoteValidation) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: fr ? "Cette version existe déjà. Rechargez la liste des citations." : "This version already exists. Reload the quotes list." };
    }
    throw error;
  }
  refreshQuotes();
  redirect(quoteHref(slug, true, filters));
}

function refreshQuotes() {
  for (const path of ["/", "/quotes", "/search", "/library/quotes"]) revalidatePath(path);
  revalidatePath("/quotes/[slug]", "page");
}

export async function archiveQuoteAction(id: number, version: string, archive: boolean) {
  await requireAdmin();
  await prisma.quote.updateMany({
    where: { id, updatedAt: new Date(version), archivedAt: archive ? null : { not: null } },
    data: { archivedAt: archive ? new Date() : null, homeEligible: false }
  });
  refreshQuotes();
}
