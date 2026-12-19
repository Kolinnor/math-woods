"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Unlink, X } from "lucide-react";
import { referenceAuthorText, type ReferenceAuthorInput } from "@/lib/reference-authors";

type Person = { id: number; name: string; lifespan: string | null };

export function ReferenceAuthorsField({ locale, authors, onChange }: { locale: "fr" | "en"; authors: ReferenceAuthorInput[]; onChange: (rows: ReferenceAuthorInput[]) => void }) {
  const fr = locale === "fr", id = useId();
  const [active, setActive] = useState<number | null>(null);
  const query = active === null ? "" : authors[active]?.name.trim() ?? "";
  const [results, setResults] = useState<Person[]>([]), [message, setMessage] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const focusNew = useRef(false);
  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focusNew.current) { list.current?.lastElementChild?.querySelector("input")?.focus(); focusNew.current = false; }
  }, [authors]);
  useEffect(() => {
    setResults([]);
    if (query.length < 2 || query.length > 160) { setMessage(""); return; }
    const controller = new AbortController();
    setMessage(fr ? "Recherche…" : "Searching…");
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/library/mathematicians/suggest?lang=${locale}&q=${encodeURIComponent(query)}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) {
          setResults(data.mathematicians);
          setMessage("");
        }
      } catch { if (!controller.signal.aborted) setMessage(fr ? "Recherche indisponible. Le nom saisi sera conservé." : "Search unavailable. The name you entered will be kept."); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, locale, fr]);
  function update(index: number, row: ReferenceAuthorInput) {
    onChange(authors.map((author, i) => i === index ? row : author));
  }
  function move(index: number, delta: number) {
    setActive(null);
    const next = [...authors];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    onChange(next);
  }
  return <fieldset className="reference-authors-field">
    <legend>{fr ? "Auteurs" : "Authors"}</legend>
    <input type="hidden" name="authors" value={referenceAuthorText(authors)} />
    <input type="hidden" name="authorEntries" value={JSON.stringify(authors)} />
    <ol className="reference-author-list" ref={list}>{authors.map((author, index) => <li key={index}>
      <div className="reference-author-name" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setActive(null);
      }}>
        <label><span className="sr-only">{fr ? `Nom de l’auteur ${index + 1}` : `Author ${index + 1} name`}</span>
          <input required maxLength={1200} value={author.name} placeholder={fr ? "Nom de la personne ou de l’organisme" : "Person or organization name"}
            onChange={event => {
              update(index, { ...author, name: event.target.value });
              if (author.mathematicianId === null) setActive(index);
            }}
            onKeyDown={event => {
              if (active === index && ["Escape", "Enter"].includes(event.key)) {
                event.preventDefault();
                setActive(null);
              }
            }}
            aria-describedby={active === index ? id : undefined} />
        </label>
        {author.mathematicianId !== null && <small>{fr ? "Fiche de mathématicien liée" : "Linked mathematician record"}</small>}
        {active === index && <div id={id} className="reference-author-suggestions">
          <small className="sr-only" role="status">{message || (fr ? "Vous pouvez choisir une fiche ou garder le nom saisi." : "Choose a record or keep the name you entered.")}</small>
          {results.length > 0 && <ul className="problem-reference-results">{results.map(person => {
            const selected = authors.some(row => row.mathematicianId === person.id);
            return <li key={person.id}><span><strong>{person.name}</strong>{person.lifespan && <small>{person.lifespan}</small>}</span>
              <button type="button" className="secondary" disabled={selected} onMouseDown={event => event.preventDefault()} onClick={() => {
                update(index, { name: person.name, mathematicianId: person.id });
                setActive(null);
                list.current?.children[index]?.querySelector("input")?.focus();
              }}>{selected ? (fr ? "Déjà ajouté" : "Already added") : (fr ? "Choisir" : "Choose")}</button>
            </li>;
          })}</ul>}
        </div>}
      </div>
      <div className="reference-author-controls">
        {authors.length > 1 && <>
        <button type="button" className="secondary" disabled={index === 0} aria-label={fr ? `Monter l’auteur ${index + 1}` : `Move author ${index + 1} up`} onClick={() => move(index, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
        <button type="button" className="secondary" disabled={index === authors.length - 1} aria-label={fr ? `Descendre l’auteur ${index + 1}` : `Move author ${index + 1} down`} onClick={() => move(index, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
        </>}
        {author.mathematicianId !== null && <button type="button" className="secondary" title={fr ? "Passer en auteur libre" : "Use a free author name"} aria-label={fr ? `Détacher l’auteur ${index + 1} de sa fiche` : `Unlink author ${index + 1} from their record`} onClick={() => update(index, { ...author, mathematicianId: null })}><Unlink size={16} aria-hidden="true" /></button>}
        <button type="button" className="secondary" aria-label={fr ? `Retirer l’auteur ${index + 1}` : `Remove author ${index + 1}`} onClick={() => { onChange(authors.filter((_, i) => i !== index)); addButton.current?.focus(); }}><X size={16} aria-hidden="true" /></button>
      </div>
    </li>)}</ol>
    <div className="reference-author-buttons">
      <button type="button" className="secondary" ref={addButton} onClick={() => {
        focusNew.current = true;
        setActive(authors.length);
        onChange([...authors, { name: "", mathematicianId: null }]);
      }}><Plus size={16} aria-hidden="true" />{fr ? "Ajouter un auteur" : "Add an author"}</button>
    </div>
  </fieldset>;
}
