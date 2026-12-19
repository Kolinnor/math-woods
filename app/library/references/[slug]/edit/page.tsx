import { notFound } from "next/navigation";
import { LibraryEditorBack } from "@/components/library/LibraryEditorBack";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { ReferenceForm } from "@/components/library/ReferenceForm";
import { LibraryTranslationEditorNav } from "@/components/library/LibraryTranslationEditorNav";
import { saveLibraryReferenceFormAction } from "@/lib/actions/library-actions";
import { requireModerator } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { libraryLanguage } from "@/lib/library";
import { canArchiveLibraryEntry, canEditLibraryReference, canReviewLibraryEntry } from "@/lib/permissions";
import { LibraryReviewActions } from "@/components/library/LibraryReviewActions";
import { upgradeLegacyBibliography } from "@/lib/reference-bibtex";

export default async function EditLibraryReferencePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { slug } = await params;
  const [user, locale, query, entry] = await Promise.all([requireModerator(), getInterfaceLocale(), searchParams, prisma.libraryReference.findUnique({ where: { slug }, include: { translations: { select: { language: true, displayTitle: true } }, authorEntries: { orderBy: { position: "asc" } }, container: { select: { id: true, canonicalTitle: true, status: true, searchable: true, mergedIntoId: true } }, work: { select: { id: true, canonicalTitle: true } } } })]);
  if (!entry || !canEditLibraryReference(user, entry)) notFound();
  let formEntry = entry;
  try { formEntry = upgradeLegacyBibliography(entry); } catch { /* Preserve malformed original BibTeX for correction. */ }
  const contentLanguage = libraryLanguage(query.lang ?? locale);
  const translation = entry.translations.find((item) => item.language === contentLanguage) ?? null;
  const baseHref = `/library/references/${entry.slug}`;
  return <LibraryPageLayout locale={locale} className="library-editor-page" titleBelowHero
    title={locale === "fr" ? "Modifier la fiche bibliographique" : "Edit bibliographic record"}
    eyebrow={<LibraryEditorBack href={`${baseHref}?lang=${contentLanguage}`} locale={locale} />}>
    <LibraryTranslationEditorNav baseHref={`${baseHref}/edit`} locale={locale}
      activeLanguage={contentLanguage} existingLanguages={entry.translations.map(item => item.language)} />
    <ReferenceForm key={contentLanguage} action={saveLibraryReferenceFormAction.bind(null, entry.id)}
      locale={locale} contentLanguage={contentLanguage} baseUpdatedAt={entry.updatedAt.toISOString()}
      values={{ ...formEntry, translation }} />
    <LibraryReviewActions entity="reference" id={entry.id} locale={locale} status={entry.status}
      needsReviewAfterEdit={!entry.reviewedAt} baseUpdatedAt={entry.updatedAt.toISOString()}
      canReview={canReviewLibraryEntry(user, entry)} canArchive={canArchiveLibraryEntry(user)} compact />
  </LibraryPageLayout>;
}
