import Link from "next/link";
import { notFound } from "next/navigation";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { ReferencePageForm } from "@/components/library/ReferencePageForm";
import { requireModerator } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { libraryLanguage } from "@/lib/library";
import { canEditLibraryReference, canViewLibraryEntry } from "@/lib/permissions";
import { partLabel, referenceParts } from "@/lib/reference-parts";

export default async function EditReferencePage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ lang?: string; part?: string }>
}) {
  const [{ slug }, query, user, locale] = await Promise.all([params, searchParams, requireModerator(), getInterfaceLocale()]);
  const language = libraryLanguage(query.lang ?? locale);
  const fr = locale === "fr";
  const key = query.part || "";
  const entry = await prisma.libraryReference.findUnique({
    where: { slug }, select: { id: true, canonicalTitle: true, mergedIntoId: true, status: true, createdById: true,
      translations: { where: { language }, select: { descriptionMarkdown: true, updatedAt: true } },
      presentationPages: { where: { key }, include: { translations: { where: { language } } } }
    }
  });
  if (!entry || entry.mergedIntoId || !canViewLibraryEntry(user, entry) || !canEditLibraryReference(user, entry)) notFound();
  const page = entry.presentationPages[0];
  const current = page?.translations[0];
  const source = entry.translations[0];
  const legacy = !current && key ? referenceParts(source?.descriptionMarkdown ?? "", [], fr).parts.find(p => p.key === key) : null;
  if (key && !page && !legacy && !/^(?:book|chapter)-[1-9]\d{0,3}$/.test(key)) notFound();
  const version = current?.version ?? 0;
  const sourceVersion = legacy ? source.updatedAt.toISOString() : undefined;
  const draftKey = `reference-page:${user.id}:${entry.id}:${key || "new"}:${language}:${version}:${sourceVersion ? source.updatedAt.getTime() : ""}`;
  const back = `/library/references/${slug}?lang=${language}${key && (page || legacy) ? "&part="+key : ""}`;
  const heading = current ? (fr ? "Modifier la page" : "Edit page") : legacy ? (fr ? "Créer une page à partir de cette section" : "Create a page from this section")
    : page ? (fr ? "Traduire la page" : "Translate page") : fr ? "Ajouter une page" : "Add a page";
  return <LibraryPageLayout locale={locale} titleBelowHero className="library-editor-page"
    eyebrow={<Link href={back as never}>{entry.canonicalTitle}</Link>} title={heading}
    meta={<span>{language === "fr" ? "Français" : "English"}</span>}>
    <ReferencePageForm key={draftKey} referenceId={entry.id} locale={locale} language={language} pageKey={key}
      title={current?.title ?? legacy?.title ?? (page ? "" : partLabel(key, language === "fr"))}
      markdown={current?.markdown ?? legacy?.markdown ?? ""} version={version}
      sourceVersion={sourceVersion} draftKey={draftKey} back={back} />
  </LibraryPageLayout>;
}
