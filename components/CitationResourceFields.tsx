"use client";

import { useEffect, useState } from "react";
import { MAX_RESOURCE_TITLE, type ProblemCitation } from "@/lib/problem-citations";
import { isCollection, safeCitationUrl, type CatalogueResult, type CitationSource } from "@/lib/citation-resources";

type Props = {
  citation: ProblemCitation;
  source?: CitationSource;
  fr: boolean;
  onChange: (patch: Partial<ProblemCitation>) => void;
  onMatch: (result: CatalogueResult) => void;
};

export function CitationResourceFields({ citation, source, fr, onChange, onMatch }: Props) {
  const collection = isCollection(source);
  const channel = source?.referenceType === "CHANNEL";
  // Hide a legacy homepage, but let someone type that same prefix on the way to a deeper link.
  const [editing, setEditing] = useState(false);
  const value = !editing && collection && citation.url === source?.url ? "" : citation.url ?? "";
  const url = safeCitationUrl(value);
  const invalid = !!value && !url;
  const [lookup, setLookup] = useState(false);
  const [suggestion, setSuggestion] = useState<{ url: string; match: CatalogueResult }>();
  const candidate = lookup && !citation.pageId && (collection || (!citation.referenceId && citation.text.trim().length <= MAX_RESOURCE_TITLE))
    && url !== source?.url ? url : null;
  useEffect(() => {
    if (!candidate) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/references/search", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: candidate }), signal: controller.signal
        });
        if (!response.ok) return;
        const { match } = await response.json();
        if (!controller.signal.aborted && match) setSuggestion({ url: candidate, match });
      } catch { /* A missing suggestion never blocks publication. */ }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [candidate]);

  const match = candidate && suggestion?.url === candidate ? suggestion.match : null;
  const error = fr ? "Saisissez une adresse http:// ou https:// sans identifiants." : "Use an http:// or https:// address without credentials.";
  return <div className={collection ? "citation-resource" : undefined}>
    {collection && <p className="muted">{channel
      ? fr ? "Si vous connaissez le titre ou le lien de la vidéo, vous pouvez les ajouter ici." : "If you know the video title or have a link, you can add them here."
      : fr ? "Si vous connaissez le titre ou le lien de la page, vous pouvez les ajouter ici." : "If you know the page title or have a link, you can add them here."}</p>}
    <div className="citation-passage-fields">
      {(collection || citation.resourceTitle) && <label>
        <span>{channel ? (fr ? "Titre de la vidéo" : "Video title") : (fr ? "Titre de la page ou du document" : "Page or document title")}</span>
        <input data-resource-title="" maxLength={MAX_RESOURCE_TITLE} value={citation.resourceTitle ?? ""}
          onChange={event => onChange({ resourceTitle: event.target.value || undefined })} />
      </label>}
      <label>
        <span>{channel ? (fr ? "Lien de la vidéo" : "Video link") : (fr ? "Lien direct" : "Direct link")}</span>
        <input data-citation-url="" type="url" inputMode="url" autoComplete="off" maxLength={2000}
          value={value} placeholder="https://…" aria-invalid={invalid}
          ref={node => { node?.setCustomValidity(invalid ? error : ""); }}
          onInvalid={event => { const details = event.currentTarget.closest("details"); if (details) details.open = true; }}
          onFocus={() => setLookup(true)}
          onBlur={() => setEditing(false)}
          onChange={event => { setLookup(true); setEditing(true); onChange({ url: event.target.value.trim() || null }); }} />
        {invalid && <span className="citation-url-error">{error}</span>}
      </label>
    </div>
    {match && match.id !== citation.referenceId && <div role="status" className="citation-match">
      <span>{fr ? "Déjà au catalogue" : "Already in the catalogue"} · <strong>{match.title}</strong></span>
      <button type="button" className="secondary" onClick={() => onMatch(match)}>{fr ? "Utiliser cette fiche" : "Use this entry"}</button>
    </div>}
  </div>;
}
