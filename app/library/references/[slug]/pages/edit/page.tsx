import Link from "next/link";
import { notFound } from "next/navigation";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { ReferencePageForm } from "@/components/library/ReferencePageForm";
import { requireModerator } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { libraryLanguage } from "@/lib/library";
import { canEditLibraryReference, canViewLibraryEntry } from "@/lib/permissions";
import { embeddedText, overviewSource, partLabel, referenceParts } from "@/lib/reference-parts";

export default async function EditReferencePage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ lang?: string; part?: string; presentation?: string }>
}) {
  const [{ slug }, query, user, locale] = await Promise.all([params, searchParams, requireModerator(), getInterfaceLocale()]);
  const language = libraryLanguage(query.lang ?? locale);
  const fr = locale === "fr";
  const key = query.part || "";
  const presentation = query.presentation === "1";
  const entry = await prisma.libraryReference.findUnique({
    where: { slug }, select: { id: true, canonicalTitle: true, mergedIntoId: true, status: true, createdById: true,
      translations: { where: { language }, select: { displayTitle: true, descriptionMarkdown: true, updatedAt: true } },
      presentationPages: { where: { key }, include: { translations: { where: { language } } } }
    }
  });
  if (!entry || entry.mergedIntoId || !canViewLibraryEntry(user, entry) || !canEditLibraryReference(user, entry)) notFound();
  const page = entry.presentationPages[0];
  const current = page?.translations[0];
  const source = entry.translations[0];
  const document = referenceParts(source?.descriptionMarkdown ?? "", [], fr);
  const overview = overviewSource(source?.descriptionMarkdown ?? "", document);
  const legacy = !current && key ? document.parts.find(p => p.key === key) : null;
  if (presentation && key && !legacy) notFound();
  if (key && !page && !legacy && !/^(?:book|chapter)-[1-9]\d{0,3}$/.test(key)) notFound();
  const version = current?.version ?? 0;
  const sourceVersion = legacy || presentation ? source?.updatedAt.toISOString() : undefined;
  const draftKey = `reference-${presentation ? "presentation" : "page"}:${user.id}:${entry.id}:${key || "new"}:${language}:${version}:${sourceVersion ? source.updatedAt.getTime() : ""}`;
  const back = `/library/references/${slug}?lang=${language}${key && (page || legacy) ? "&part="+key : ""}`;
  const heading = presentation
    ? legacy ? (fr ? "Modifier la partie" : "Edit section")
      : overview.text.trim() ? (fr ? "Modifier la présentation" : "Edit overview") : (fr ? "Rédiger une présentation" : "Write an overview")
    : current ? (fr ? "Modifier la partie" : "Edit section") : legacy ? (fr ? "Créer une page à partir de cette section" : "Create a page from this section")
    : page ? (fr ? "Traduire la partie" : "Translate section") : fr ? "Ajouter une partie" : "Add a section";
  return <LibraryPageLayout locale={locale} titleBelowHero className="library-editor-page"
    eyebrow={<Link href={back as never}>{source?.displayTitle || entry.canonicalTitle}{presentation && legacy ? " · " + legacy.title : ""}</Link>} title={heading}
    meta={<span>{language === "fr" ? "Français" : "English"}</span>}>
    {presentation && !key && overview.includesParts && <p className="muted">{fr
      ? "Ce texte contient aussi des parties du livre. Vous pouvez les modifier séparément depuis le sommaire."
      : "This text also includes sections of the book. You can edit them individually from the contents."}</p>}
    <ReferencePageForm key={draftKey} referenceId={entry.id} locale={locale} language={language} pageKey={key} presentation={presentation}
      title={current?.title ?? legacy?.title ?? (page ? "" : partLabel(key, language === "fr"))}
      markdown={presentation ? (legacy ? embeddedText(legacy.markdown) : overview.text) : current?.markdown ?? legacy?.markdown ?? ""} version={version}
      sourceVersion={sourceVersion} draftKey={draftKey} back={back} />
  </LibraryPageLayout>;
}
