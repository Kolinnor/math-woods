import Link from "next/link";
import { citationUrl, type ProblemCitation } from "@/lib/problem-citations";
import { citationAuthor, citationLinks, isCollection } from "@/lib/citation-resources";
import { referenceRoleLabel } from "@/lib/library";
import type { IllustratedCitation } from "@/lib/citation-images";
import { ImageCredit } from "@/components/library/ImageCredit";

function LinkedText({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s<>"']+)/g).map((part, index) => {
    if (!/^https?:\/\//.test(part)) return part;
    const candidate = part.replace(/[.,;!?]+$/, "");
    try { const url = citationUrl(candidate); return <span key={index}><a href={url!} target="_blank" rel="noreferrer">{candidate}</a>{part.slice(candidate.length)}</span>; }
    catch { return part; }
  })}</>;
}

type PageLink = { title: string; href: string };
function CitationTitle({ citation, locale, page }: { page?: PageLink; citation: IllustratedCitation; locale: "fr" | "en" }) {
  const fr = locale === "fr";
  const { direct, about, video, timed } = citationLinks(citation, citation.source);
  const channel = citation.source?.referenceType === "CHANNEL";
  const showActions = isCollection(citation.source) || video;
  const action = video ? (fr ? "Voir la vidéo" : "Watch video") : (fr ? "Consulter la page" : "View page");
  const parts = citation.text.split(" — ");
  const text = channel && parts.length === 2 && !citationAuthor(parts[0], parts[1]) ? parts[1] : citation.text;
  const title = direct && !showActions
    ? <a href={direct} target="_blank" rel="noreferrer">{text}</a>
    : <LinkedText text={text} />;
  return <div className="problem-citation-title">
    {citation.image && <div className="problem-citation-image">
      <img src={citation.image.url} alt={citation.image.alt} width={citation.image.size} height={citation.image.size} loading="lazy" />
      <ImageCredit credit={citation.image.credit} creditUrl={citation.image.creditUrl} license={citation.image.license} label={locale === "fr" ? "Crédits de l’image" : "Image credits"} />
    </div>}
    <span>
      {citation.role !== "SOURCE" && <span className="citation-role">{referenceRoleLabel(citation.role, locale)}</span>}
      {title}{citation.resourceTitle && <> — <cite>{citation.resourceTitle}</cite></>}
      {citation.locator && !timed && <> · <LinkedText text={citation.locator} /></>}
      {showActions && (direct || about) && <span className="citation-actions">
        {direct && <a href={direct} target="_blank" rel="noreferrer">
          {action}{timed && (fr ? " à " : " at ") + citation.locator}
        </a>}
        {about && <a href={about} target="_blank" rel="noreferrer">
          {channel ? (fr ? "Découvrir la chaîne" : "Visit channel") : (fr ? "Visiter le site" : "Visit website")}
        </a>}
      </span>}
      {page && <Link className="citation-summary" prefetch={false} href={page.href as never}>
        {locale === "fr" ? "Résumé" : "Summary"} · {page.title}
      </Link>}
    </span>
  </div>;
}

function CitationDetails({ citation }: { citation: ProblemCitation }) {
  if (!citation.note) return null;
  return <div className="problem-citation-note">
    {citation.note && <p><LinkedText text={citation.note} /></p>}
  </div>;
}

// Callers filter visibility on the server before passing data to client components.
export function ProblemCitations({ citations, isOriginal = false, locale = "fr", exportHref, pageLinks = {} }: { pageLinks?: Record<number, PageLink>; citations: IllustratedCitation[]; isOriginal?: boolean; locale?: "en" | "fr"; exportHref?: string }) {
  if (!citations.length && !isOriginal) return null;
  const [first, ...others] = citations;
  const canExport = Boolean(exportHref && citations.length);
  const hasDetails = Boolean(others.length || first?.note || canExport);
  return <section className="problem-citations-reading" aria-label={locale === "fr" ? "Références" : "References"}>
    <h2>{locale === "fr" ? "Références" : "References"}</h2>
    {isOriginal && <p>{locale === "fr" ? "Problème original" : "Original problem"}</p>}
    {first && <ol><li><CitationTitle citation={first} locale={locale} page={first.pageId ? pageLinks[first.pageId] : undefined} /></li></ol>}
    {hasDetails && <details className="problem-citations-details">
      <summary>{locale === "fr" ? "Détails" : "Details"}</summary>
      {first && <CitationDetails citation={first} />}
      {others.length > 0 && <ol start={2}>{others.map(citation => <li key={citation.citationKey}>
        <CitationTitle citation={citation} locale={locale} page={citation.pageId ? pageLinks[citation.pageId] : undefined} />
        <CitationDetails citation={citation} />
      </li>)}</ol>}
      {canExport && <p className="problem-citations-export">
        <span>{locale === "fr" ? "Télécharger :" : "Download:"}</span>{" "}
        <a href={`${exportHref}?format=bibtex`} aria-label={locale === "fr" ? "Télécharger les références au format BibTeX" : "Download references as BibTeX"}>BibTeX</a>
        <span aria-hidden="true"> · </span>
        <a href={`${exportHref}?format=json`} aria-label={locale === "fr" ? "Télécharger les références au format JSON" : "Download references as JSON"}>JSON</a>
      </p>}
    </details>}
  </section>;
}
