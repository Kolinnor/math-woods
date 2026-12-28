import { notFound, redirect } from "next/navigation";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { LibraryTabs } from "@/components/library/LibraryTabs";
import { QuoteForm } from "@/components/quotes/QuoteForm";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { localizedTranslation } from "@/lib/library-queries";

export async function QuoteEditor({ slug, translate = false, admin }: { slug?: string; translate?: boolean; admin: boolean }) {
  const locale = await getInterfaceLocale();
  const fr = locale === "fr";
  const original = slug ? await prisma.quote.findFirst({
    where: { slug, archivedAt: null },
    include: {
      mathematician: { select: { id: true, name: true, status: true, portraitUrl: true, portraitCrop: true,
        translations: { select: { displayName: true, language: true } } } },
      reference: { select: { id: true, canonicalTitle: true, searchable: true, mergedIntoId: true, status: true,
        translations: { select: { displayTitle: true, language: true } } } },
      relatedProblems: { where: { problem: { status: "PUBLISHED", listed: true } }, select: { problem: { select: { slug: true } } } },
      relatedConcepts: { where: { concept: { canAppearInConceptBrowser: true } }, select: { concept: { select: { slug: true } } } }
    }
  }) : null;
  if ((slug || translate) && !original) notFound();
  const language = translate ? (original?.language === "fr" ? "en" : "fr") : original?.language ?? locale;
  if (translate && original) {
    const existing = await prisma.quote.findUnique({
      where: { translationGroupId_language: { translationGroupId: original.translationGroupId, language } },
      select: { slug: true, archivedAt: true }
    });
    if (existing) {
      if (existing.archivedAt) redirect("/library/quotes?status=archived");
      redirect(`/library/quotes/${existing.slug}/edit`);
    }
  }
  const person = original?.mathematician;
  const reference = original?.reference;
  const initial = original ? {
    id: original.id, version: original.updatedAt.toISOString(), text: original.text, language: original.language,
    attribution: original.attribution, attributedTo: original.attributedTo ?? "",
    dateLabel: original.dateLabel ?? "", passage: original.passage ?? "",
    provenance: original.provenance === "Unknown" ? "" : original.provenance,
    provenanceDetails: original.provenanceDetails ?? "", noteMarkdown: original.noteMarkdown ?? "",
    homeEligible: original.homeEligible,
    problemSlugs: original.relatedProblems.map(link => link.problem.slug).join(" "),
    conceptSlugs: original.relatedConcepts.map(link => link.concept.slug).join(" "),
    person: person?.status === "PUBLISHED" ? {
      id: person.id, label: localizedTranslation(person.translations, language)?.displayName || person.name,
      portraitUrl: person.portraitUrl, portraitCrop: person.portraitCrop
    } : null,
    reference: reference?.status === "PUBLISHED" && reference.searchable && !reference.mergedIntoId
      ? { id: reference.id, label: localizedTranslation(reference.translations, language)?.displayTitle || reference.canonicalTitle } : null
  } : null;
  const title = translate ? (fr ? "Traduire la citation" : "Translate quote")
    : original ? (fr ? "Modifier la citation" : "Edit quote") : (fr ? "Ajouter une citation" : "Add a quote");
  return <LibraryPageLayout title={title} locale={locale}>
    <LibraryTabs active="quotes" locale={locale} />
    <QuoteForm key={slug ?? "new"} admin={admin} initial={initial} locale={locale} translating={translate} />
  </LibraryPageLayout>;
}
