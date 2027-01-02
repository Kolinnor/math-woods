"use client";
import { useEffect, useId, useRef, useState } from "react";
import { browserUUID } from "@/lib/browser-uuid";
import { LibraryReferenceRole } from "@prisma/client";
import { citationAdditionalDetails, samePassage, parseProblemCitations, MAX_PROBLEM_CITATIONS, type ProblemCitation } from "@/lib/problem-citations";
import { FieldHelp } from "@/components/FieldHelp";
import { clearAcknowledgedCitationDraft } from "@/components/CitationDraftReceipt";
import { ProblemCitations } from "@/components/ProblemCitations";
import { parseConceptCitations } from "@/lib/concept-citations";
import { referenceRoleLabel } from "@/lib/library";
import { catalogueCitationTitle, citationAuthor, isCollection, knownReferenceLabel, passageHint, safeCitationUrl, type CatalogueResult as Result, type CitationSource } from "@/lib/citation-resources";
import { CitationResourceFields } from "@/components/CitationResourceFields";

function blank(citationKey: string): ProblemCitation {
  return { citationKey, referenceId: null, text: "", url: null, locator: null, note: null, role: LibraryReferenceRole.SOURCE, isPrimary: false, spoiler: false };
}
function meaningful(items: ProblemCitation[]) { return items.filter((c) => c.text.trim() || c.referenceId || c.resourceTitle || c.url || c.locator || c.note); }
function initialRows(items: ProblemCitation[], original: boolean) {
  return original ? meaningful(items) : items.length ? items : [blank("initial")];
}

export function ProblemCitationEditor({ initial, initialOriginal = false, draftKey, locale, allowPages = false, contentType = "problem" }: { allowPages?: boolean; initial: ProblemCitation[]; initialOriginal?: boolean; draftKey: string; locale: "en" | "fr"; contentType?: "problem" | "concept" }) {
  const fr = locale === "fr";
  const isConcept = contentType === "concept";
  const fieldName = isConcept ? "conceptCitations" : "problemCitations";
  const id = useId();
  const [citations, setCitations] = useState<ProblemCitation[]>(() => initialRows(initial, initialOriginal));
  const [base, setBase] = useState(initial);
  const [original, setOriginal] = useState(initialOriginal);
  const [originalBase, setOriginalBase] = useState(initialOriginal);
  const [token, setToken] = useState("");
  const [restored, setRestored] = useState(false);
  const [preview, setPreview] = useState(false);
  const [query, setQuery] = useState("");
  const [work, setWork] = useState<Result | null>(null);
  const [offset, setOffset] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const section = useRef<HTMLElement>(null);
  const initialJson = JSON.stringify(initial);
  const [pages, setPages] = useState<Record<number, { id: number; title: string }[]>>({});
  const [sources, setSources] = useState<Record<number, CitationSource>>({});
  const [known, setKnown] = useState<Result[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/references/search?known=1", { signal: controller.signal }).then(async response => {
      if (!response.ok) return;
      const data = await response.json() as { references: Result[] };
      if (!controller.signal.aborted) setKnown(data.references);
    }).catch(() => { /* These shortcuts are optional: the search still works. */ });
    return () => controller.abort();
  }, []);
  const missingIds = [...new Set(citations.flatMap(c => c.referenceId && !sources[c.referenceId] ? [c.referenceId] : []))].sort().join(",");
  useEffect(() => {
    if (!missingIds) return;
    const controller = new AbortController();
    fetch("/api/references/search", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: missingIds.split(",").map(Number) }), signal: controller.signal
    }).then(async response => {
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted) setSources(current => ({ ...current, ...data }));
    }).catch(() => { /* Preserve local fields when optional catalogue details are offline. */ });
    return () => controller.abort();
  }, [missingIds]);
  function remember(result: Result) {
    setSources(current => ({ ...current, [result.id]: { referenceType: result.referenceType, url: safeCitationUrl(result.url) } }));
  }
  const pageIds = allowPages ? [...new Set(citations.flatMap(c => c.referenceId ? [c.referenceId] : []))].sort().join(",") : "";
  useEffect(() => {
    if (!pageIds) return;
    const controller = new AbortController();
    fetch(`/api/library/reference-pages?ids=${pageIds}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const results = await response.json();
        if (!controller.signal.aborted) setPages(results);
      }).catch(() => { /* Preserve existing links if the optional selector is offline. */ });
    return () => controller.abort();
  }, [pageIds]);

  useEffect(() => {
    clearAcknowledgedCitationDraft();
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) ?? "null");
      if (saved && Array.isArray(saved.citations) && Array.isArray(saved.base)) {
        if (typeof saved.token !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(saved.token)) throw new Error("Invalid draft token.");
        // Empty draft rows are UI placeholders, not submitted citations.
        parseProblemCitations(saved.citations.map((c: ProblemCitation) => ({ ...c, text: typeof c.text === "string" && !c.text.trim() ? "draft" : c.text, url: null })), true);
        if (saved.citations.some((c: ProblemCitation) => c.url !== null && (typeof c.url !== "string" || c.url.length > 2000))) throw new Error("Invalid draft URL.");
        setCitations(initialRows(saved.citations, typeof saved.original === "boolean" ? saved.original : initialOriginal));
        setBase(parseProblemCitations(saved.base));
        setOriginal(typeof saved.original === "boolean" ? saved.original : initialOriginal);
        setOriginalBase(typeof saved.originalBase === "boolean" ? saved.originalBase : initialOriginal);
        setToken(saved.token);
        setRestored(true);
        return;
      }
    } catch { /* Corrupt or unavailable local storage must not block editing. */ }
    const current = JSON.parse(initialJson) as ProblemCitation[];
    setCitations(initialRows(current, initialOriginal));
    setBase(current);
    setOriginal(initialOriginal);
    setOriginalBase(initialOriginal);
    setToken(browserUUID());
  }, [draftKey, initialJson, initialOriginal]);

  function change(next: ProblemCitation[], nextOriginal = original) {
    const nextToken = browserUUID();
    setCitations(next);
    setOriginal(nextOriginal);
    setToken(nextToken);
    try { localStorage.setItem(draftKey, JSON.stringify({ citations: next, base, original: nextOriginal, originalBase, token: nextToken })); } catch { /* Keep the form usable. */ }
  }
  function update(key: string, patch: Partial<ProblemCitation>) {
    change(citations.map((c) => c.citationKey === key ? { ...c, ...patch } : c));
  }
  function close() { dialog.current?.close(); setOpen(false); searchButton.current?.focus(); }
  function focusPassage(key: string) {
    requestAnimationFrame(() => {
      section.current?.querySelector<HTMLElement>(`[data-citation="${key}"]`)?.focus();
    });
  }
  function addPassage(from: ProblemCitation, source = from.referenceId ? sources[from.referenceId] : undefined) {
    if (meaningful(citations).length >= MAX_PROBLEM_CITATIONS) return;
    const key = browserUUID();
    const url = isCollection(source) ? null : source ? safeCitationUrl(source.url) : from.url;
    change([...meaningful(citations), { ...blank(key), referenceId: from.referenceId, text: from.text, url, role: from.role, spoiler: from.spoiler }]);
    requestAnimationFrame(() => section.current?.querySelector<HTMLInputElement>(`[data-citation="${key}"] :is([data-resource-title],[data-locator])`)?.focus());
  }
  function useMatch(citation: ProblemCitation, result: Result) {
    remember(result);
    const title = citation.resourceTitle?.trim() || (!citation.referenceId && citation.text.trim() !== citation.url ? citation.text.trim() : "");
    update(citation.citationKey, {
      referenceId: result.id, text: catalogueCitationTitle(result, fr),
      resourceTitle: title && title !== result.title ? title : undefined
    });
    focusPassage(citation.citationKey);
  }
  function choose(result: Result) {
    remember(result);
    const existing = citations.find((c) => c.referenceId === result.id);
    if (existing) { close(); addPassage(existing, result); return; }
    const key = browserUUID();
    const next = [...meaningful(citations), { ...blank(key), referenceId: result.id, text: catalogueCitationTitle(result, fr),
      url: isCollection(result) ? null : safeCitationUrl(result.url) }];
    change(next);
    close();
    focusPassage(key);
  }

  useEffect(() => {
    if (!open || (!work && query.trim().length < 2)) { setResults([]); setMore(false); setLoading(false); setError(""); return; }
    const controller = new AbortController();
    setLoading(true); setError("");
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/references/search?${work ? `workId=${work.id}` : `q=${encodeURIComponent(query)}`}&offset=${offset}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Search failed");
        const data = await response.json() as { references: Result[]; more: boolean };
        if (!controller.signal.aborted) { setResults(data.references); setMore(data.more); }
      } catch {
        if (!controller.signal.aborted) { setError(fr ? "La recherche est indisponible. Vous pouvez utiliser un texte libre." : "Search is unavailable. You can use a free reference."); setResults([]); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, offset, open, fr, work]);

  const selected = meaningful(citations);
  return <section className="problem-citation-editor" ref={section} aria-labelledby={`${id}-heading`}>
    <h2 id={`${id}-heading`}>{fr ? "Références (facultatif)" : "References (optional)"}</h2>
    <p className="muted">{fr ? "Vous pouvez laisser les références vides." : "It’s fine to leave references blank."}</p>
    {(!isConcept || known.length > 0) && <div className="problem-citation-known" role="group" aria-labelledby={`${id}-known`}>
      <strong id={`${id}-known`}>{fr ? "Références courantes" : "Common references"}</strong>
      {!isConcept && <div className="problem-citation-original"><label className="problem-citation-checkbox"><input type="checkbox" disabled={!token} checked={original} onChange={(e) => change(initialRows(citations, e.target.checked), e.target.checked)} /><span>{fr ? "Problème original de Math Woods" : "Original Math Woods problem"}</span></label><FieldHelp text={fr ? "Cochez cette case si vous avez créé ce problème et qu’il n’est pas disponible ailleurs." : "Check this box if you created this problem and it is not available elsewhere."} /></div>}
      {known.map(result => <button key={result.id} type="button" className="secondary" disabled={!token || selected.length >= MAX_PROBLEM_CITATIONS}
        onClick={() => choose(result)}>+ {knownReferenceLabel(result, fr)}</button>)}
    </div>}
    {restored && <p role="status">{fr ? "Brouillon de références récupéré." : "Reference draft restored."} <button type="button" className="secondary" onClick={() => { setBase(initial); setOriginal(initialOriginal); setOriginalBase(initialOriginal); setCitations(initialRows(initial, initialOriginal)); try { localStorage.removeItem(draftKey); } catch {} setRestored(false); }}>{fr ? "Reprendre les références enregistrées" : "Use saved references"}</button></p>}
    <input type="hidden" name="isOriginal" value={String(original)} />
    <input type="hidden" name="isOriginalBase" value={String(originalBase)} />
    <input type="hidden" name={fieldName} value={JSON.stringify(isConcept ? selected.map(c => ({ ...c, spoiler: false, isPrimary: false })) : selected)} />
    <input type="hidden" name={`${fieldName}Base`} value={JSON.stringify(isConcept ? parseConceptCitations(base) : base)} />
    <input type="hidden" name="citationDraftKey" value={draftKey} />
    <input type="hidden" name="citationDraftToken" value={token} />
    <div className="problem-citation-list">{citations.map((c, index) => {
      const source = c.referenceId ? sources[c.referenceId] : undefined;
      const video = source?.referenceType === "VIDEO" || source?.referenceType === "CHANNEL";
      const fields = <CitationResourceFields citation={c} source={source} fr={fr}
        onChange={patch => update(c.citationKey, patch)} onMatch={match => useMatch(c, match)} />;
      return <fieldset key={c.citationKey} disabled={!token} data-citation={c.citationKey} tabIndex={-1} className="problem-citation-card">
      <legend id={`${id}-citation-${c.citationKey}`}>{fr ? `Référence ${index + 1}` : `Reference ${index + 1}`}</legend>
      <div className="problem-citation-card-heading">
        {c.referenceId ? <strong>{c.text}</strong> : <label>
          <textarea aria-labelledby={`${id}-citation-${c.citationKey}`} rows={2} maxLength={2000} value={c.text}
            ref={(input) => { input?.setCustomValidity(meaningful([c]).length > 0 && !c.text.trim() ? (fr ? "Indiquez la référence à laquelle ces précisions se rapportent, ou retirez cette référence." : "Enter the reference these details belong to, or remove this reference.") : ""); }}
            placeholder={isConcept ? (fr ? "Ex. : auteur, titre du livre ou lien vers un article" : "E.g. author, book title or article link") : (fr ? "Ex. : Olympiades 2018, exercice 3" : "E.g. Olympiad 2018, problem 3")} onChange={(e) => update(c.citationKey, { text: e.target.value })} />
        </label>}
        <button type="button" className="secondary" aria-label={fr ? `Retirer la référence ${index + 1}` : `Remove reference ${index + 1}`} onClick={() => change(citations.filter((item) => item.citationKey !== c.citationKey))}>{fr ? "Retirer" : "Remove"}</button>
      </div>
      {isCollection(source) && fields}
      {c.referenceId && <div className="citation-passage-fields">
        <label><span>{video ? (fr ? "Passage ou minutage" : "Passage or timestamp") : "Passage"}</span>
          <input data-locator="" maxLength={1000} value={c.locator ?? ""}
            placeholder={passageHint(source?.referenceType, fr)}
            ref={input => { input?.setCustomValidity(citations.slice(0, index).some(item => samePassage(item, c))
              ? (fr ? "Ce passage est déjà cité. Précisez un autre passage ou retirez le doublon." : "This passage is already cited. Specify a different passage or remove this citation.") : ""); }}
            onChange={event => update(c.citationKey, { locator: event.target.value || null })} />
        </label>
        {allowPages && (pages[c.referenceId]?.length || c.pageId ? <label>
          <span>{fr ? "Résumé associé (facultatif)" : "Related summary (optional)"}</span>
          <select data-page="" value={c.pageId ?? ""} onChange={event => update(c.citationKey, { pageId: Number(event.target.value) || undefined })}>
            <option value="">{fr ? "Aucun" : "None"}</option>
            {c.pageId && !pages[c.referenceId]?.some(p => p.id === c.pageId) && <option value={c.pageId}>{fr ? "Résumé actuel" : "Current summary"}</option>}
            {pages[c.referenceId]?.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </label> : null)}
      </div>}
      {!isConcept && <label className="problem-citation-checkbox"><input type="checkbox" checked={c.spoiler} onChange={(e) => update(c.citationKey, { spoiler: e.target.checked })} /><span>{fr ? "Masquer cette référence jusqu’à résolution" : "Hide this reference until solved"}</span></label>}
      <details data-details={c.citationKey}><summary id={`${id}-details-${c.citationKey}`}>{fr ? "Précisions supplémentaires" : "Additional details"}</summary>
        {!isCollection(source) && fields}
        <label><span>{fr ? "Rôle de la référence" : "Reference role"}</span>
          <select data-role="" value={c.role} onChange={event => update(c.citationKey, { role: event.target.value as LibraryReferenceRole })}>
            {Object.values(LibraryReferenceRole).map(role => <option key={role} value={role}>{referenceRoleLabel(role, locale)}</option>)}
          </select>
        </label>
        <textarea aria-labelledby={`${id}-details-${c.citationKey}`} data-passage={c.citationKey} rows={3} maxLength={8000} value={c.referenceId ? c.note ?? "" : citationAdditionalDetails({ ...c, url: null })} onChange={(e) => update(c.citationKey, c.referenceId ? { note: e.target.value || null } : { note: e.target.value || null, locator: null })} placeholder={fr ? "Commentaire…" : "Comment…"} />
        {c.referenceId && <button type="button" className="secondary" onClick={() => update(c.citationKey, { referenceId: null, pageId: undefined })}>{fr ? "Conserver comme texte libre" : "Keep as a free reference"}</button>}
      </details>
      {c.referenceId && !citations.slice(index + 1).some(next => next.referenceId === c.referenceId) &&
        <button type="button" className="secondary citation-more" disabled={selected.length >= MAX_PROBLEM_CITATIONS}
          onClick={() => addPassage(c)}>{source?.referenceType === "CHANNEL" ? (fr ? "Citer une autre vidéo" : "Cite another video")
            : source?.referenceType === "WEBSITE" ? (fr ? "Citer une autre page" : "Cite another page")
            : fr ? "Citer un autre passage" : "Cite another passage"}</button>}
    </fieldset>;
    })}</div>
    <div className="problem-citation-buttons">
      <button type="button" className="secondary" disabled={!token || citations.length >= MAX_PROBLEM_CITATIONS} onClick={() => change([...citations, blank(browserUUID())])}>{fr ? "+ Ajouter une référence" : "+ Add a reference"}</button>
      <button type="button" className="secondary" ref={searchButton} disabled={!token || selected.length >= MAX_PROBLEM_CITATIONS} aria-haspopup="dialog" onClick={() => { setOpen(true); dialog.current?.showModal(); searchInput.current?.focus(); }}>{fr ? "Rechercher dans le catalogue" : "Search the catalogue"}</button>
      {(selected.length > 0 || original) && <button type="button" className="secondary" aria-expanded={preview} onClick={() => setPreview(!preview)}>{fr ? "Aperçu des références" : "Preview references"}</button>}
    </div>
    {preview && <ProblemCitations citations={selected.map(c => ({ ...c, source: c.referenceId ? sources[c.referenceId] : undefined }))} isOriginal={!isConcept && original} locale={locale} />}
    <dialog ref={dialog} className="problem-reference-dialog" aria-labelledby={`${id}-search-title`} onCancel={() => { setOpen(false); searchButton.current?.focus(); }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="problem-reference-dialog-header"><h2 id={`${id}-search-title`}>{fr ? "Rechercher une référence" : "Find a reference"}</h2><button type="button" className="secondary" onClick={close}>{fr ? "Fermer" : "Close"}</button></div>
      <label><span>{fr ? "Titre, auteur, ISBN ou DOI" : "Title, author, ISBN or DOI"}</span><input ref={searchInput} value={query} maxLength={120} onChange={(e) => { setQuery(e.target.value); setWork(null); setOffset(0); }} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} autoComplete="off" /></label>
      {work && <div><button type="button" className="secondary" onClick={() => { setWork(null); setOffset(0); }}>{fr ? "Retour aux œuvres" : "Back to works"}</button><p><strong>{work.title}</strong> — {fr ? "Éditions disponibles" : "Available editions"}</p><button type="button" className="secondary" onClick={() => choose(work)}>{fr ? "Citer l’œuvre sans préciser d’édition" : "Cite the work without specifying an edition"}</button></div>}
      <div role="status" aria-live="polite">{loading ? (fr ? "Recherche…" : "Searching…") : error || (!work && query.trim().length < 2 ? (fr ? "Saisissez au moins deux caractères." : "Enter at least two characters.") : fr ? `${results.length} résultat(s)` : `${results.length} result(s)`)}</div>
      {!loading && <ul className="problem-reference-results">{results.map((r) => <li key={r.id}><div><strong>{r.title}</strong><p>{[citationAuthor(r.authors, r.title), r.containerTitle, r.edition, r.volume ? `vol. ${r.volume}` : null, r.translator, r.publisher, r.year].filter(Boolean).join(" · ")}</p></div><div className="problem-citation-buttons"><button type="button" className="secondary" onClick={() => choose(r)}>{citations.some(c => c.referenceId === r.id) ? (fr ? "Citer un autre passage" : "Cite another passage") : (fr ? "Choisir" : "Choose")}</button>{!!r.editionCount && <button type="button" className="secondary" onClick={() => { setWork(r); setOffset(0); }}>{fr ? `Voir les éditions (${r.editionCount})` : `View editions (${r.editionCount})`}</button>}</div></li>)}</ul>}
      <div className="problem-citation-buttons">{offset > 0 && <button type="button" className="secondary" onClick={() => setOffset(Math.max(0, offset - 10))}>{fr ? "Précédents" : "Previous"}</button>}{more && !loading && <button type="button" className="secondary" onClick={() => setOffset(offset + 10)}>{fr ? "Suivants" : "Next"}</button>}</div>
      <button type="button" className="secondary" onClick={() => { close(); const key = browserUUID(); change([...meaningful(citations), { ...blank(key), text: query }]); requestAnimationFrame(() => section.current?.querySelector<HTMLTextAreaElement>("fieldset:last-child textarea")?.focus()); }}>{fr ? "Utiliser un texte libre" : "Use a free reference"}</button>
    </dialog>
  </section>;
}
