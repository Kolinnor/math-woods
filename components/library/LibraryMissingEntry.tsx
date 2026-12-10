import Link from "next/link";
import { notFound } from "next/navigation";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { missingEditorLink, missingLibraryTitle, type LibraryLinkType } from "@/lib/editor-links";

export function LibraryMissingEntry({ type, slug, title, locale }: {
  type: LibraryLinkType; slug: string; title: unknown; locale: "fr" | "en";
}) {
  const cleanTitle = missingLibraryTitle(slug, title);
  const link = cleanTitle && missingEditorLink(type, cleanTitle, cleanTitle);
  if (!link) notFound();
  const fr = locale === "fr";
  return <LibraryPageLayout locale={locale} titleBelowHero title={link.title}>
    <section className="panel grid gap-4 p-5">
      <h2>{fr ? "Cette fiche n’existe pas encore." : "This entry does not exist yet."}</h2>
      <p>{fr ? "Ce lien pointe vers une fiche de la bibliothèque qui reste à rédiger. Vous pouvez la créer maintenant ou y revenir plus tard." : "This link points to a future library entry. You can create it now or come back later."}</p>
      <div><Link className="button" href={link.createHref as never}>{fr ? "Créer la fiche" : "Create entry"}</Link></div>
    </section>
  </LibraryPageLayout>;
}
