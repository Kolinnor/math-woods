import { cleanWikiLinkTarget } from "@/lib/wikilinks";
import { LibraryEditorBack } from "@/components/library/LibraryEditorBack";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { MathematicianForm } from "@/components/library/MathematicianForm";
import { saveMathematicianFormAction } from "@/lib/actions/library-actions";
import { requireModerator } from "@/lib/auth";
import { getInterfaceLocale } from "@/lib/i18n/server";

export default async function NewLibraryMathematicianPage({ searchParams }: { searchParams?: Promise<{ title?: string }> }) {
  const query = await searchParams;
  const title = typeof query?.title === "string" ? cleanWikiLinkTarget(query.title).slice(0, 80) : "";
  const [, locale] = await Promise.all([requireModerator(), getInterfaceLocale()]);
  return <LibraryPageLayout locale={locale} className="library-editor-page" titleBelowHero title={locale === "fr" ? "Ajouter un mathématicien" : "Add a mathematician"}><LibraryEditorBack href="/library/mathematicians" locale={locale} /><MathematicianForm action={saveMathematicianFormAction.bind(null, null)} locale={locale} values={{ name: title }} /></LibraryPageLayout>;
}
