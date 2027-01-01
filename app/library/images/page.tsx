import Link from "next/link";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { LibraryTabs } from "@/components/library/LibraryTabs";
import { LibraryPagination } from "@/components/library/LibraryPagination";
import { CopyIllustration } from "@/components/library/CopyIllustration";
import { requireOwner } from "@/lib/auth";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { libraryImages, IMAGES_PER_PAGE } from "@/lib/library-images";
import { libraryCopy } from "@/lib/library-copy";

export default async function LibraryImages({ searchParams }: {
  searchParams: Promise<{ q?: string; kind?: string; page?: string }>;
}) {
  const user = await requireOwner();
  const locale = await getInterfaceLocale();
  const fr = locale === "fr";
  const copy = libraryCopy[locale];
  const query = await searchParams;
  const q = String(query.q ?? "").trim().slice(0, 120);
  const kind = ["mathematicians", "history", "references"].includes(query.kind ?? "") ? query.kind! : "";
  const page = Math.min(100000, Math.max(1, Number.parseInt(query.page ?? "", 10) || 1));
  const images = await libraryImages(locale, kind, q, page);
  const search = fr ? "Titre, crédit ou licence" : "Title, credit or license";
  return <LibraryPageLayout locale={locale} className="library-catalogue-page" title="Images">
    <LibraryTabs active="images" locale={locale} role={user.role} />
    <form className="image-catalogue-search" action="/library/images">
      <input type="search" aria-label={search} name="q" defaultValue={q} placeholder={search} maxLength={120} />
      <select aria-label="Collection" name="kind" defaultValue={kind}>
        <option value="">{fr ? "Toutes les collections" : "All collections"}</option>
        <option value="mathematicians">{copy.mathematicians}</option>
        <option value="history">{copy.history}</option>
        <option value="references">{copy.references}</option>
      </select>
      <button type="submit">{fr ? "Rechercher" : "Search"}</button>
    </form>
    <div className="image-catalogue">
      {images.map(image => <article key={image.kind + image.slug} className="image-catalogue-card">
        <img src={image.src} alt={image.imageAlt || image.title} loading="lazy" decoding="async" />
        <div data-image-info="" data-credit={image.imageCredit} data-source={image.imageCreditUrl}
          data-license={image.imageLicense} data-details={image.details}>
          <Link href={`/library/${image.kind}/${image.slug}` as never} prefetch={false}>{image.title}</Link>
          <small>{[image.imageCredit, image.imageLicense].filter(Boolean).join(" · ")}</small>
        </div>
        <CopyIllustration image={image} fr={fr} />
      </article>)}
    </div>
    {!images.length && <p>{fr ? "Aucune image trouvée." : "No images found."} <Link href="/library/images">{fr ? "Réinitialiser" : "Reset"}</Link></p>}
    <LibraryPagination pathname="/library/images" query={{ q, kind }} page={page}
      totalPages={Math.ceil((images[0]?.total ?? 0) / IMAGES_PER_PAGE)} locale={locale} />
  </LibraryPageLayout>;
}
