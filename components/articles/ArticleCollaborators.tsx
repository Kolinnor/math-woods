"use client";

import { useId, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { UserAvatar } from "@/components/UserAvatar";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import { searchPhrase } from "@/lib/search-text";

export type Collaborator = {
  profileSlug: string;
  name: string;
  avatarUrl: string | null;
  avatarBackground: string | null;
  selected: boolean;
};

function Person({ person }: { person: Collaborator }) {
  return <>
    <UserAvatar user={{ ...person, username: person.profileSlug, displayName: person.name }} size="sm" />
    <span className="essay-person"><strong>{person.name}</strong> <small>@{person.profileSlug}</small></span>
  </>;
}

export function ArticleCollaborators({ candidates, fr, onChange }: {
  candidates: Collaborator[];
  fr: boolean;
  onChange: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState(() => candidates.filter(person => person.selected));
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const full = selected.length >= CONTENT_LIMITS.articleEditors;
  const term = searchPhrase(query);
  const matches = candidates.filter(person =>
    !selected.some(other => other.profileSlug === person.profileSlug) &&
    (searchPhrase(person.name).includes(term) || searchPhrase(person.profileSlug).includes(term))
  ).slice(0, 6);
  const expanded = open && !full;
  const label = fr ? "Rechercher un collaborateur" : "Find a collaborator";

  function change(next: Collaborator[]) {
    setSelected(next);
    setQuery("");
    setActive(0);
    input.current?.focus();
    setOpen(false);
    onChange();
  }

  return <details className="essay-collaborators" open={candidates.some(person => person.selected)}>
    <summary>{fr ? "Collaborateurs" : "Collaborators"}</summary>
    <input type="hidden" name="editors" value={selected.map(person => person.profileSlug).join(",")} />
    {selected.length > 0 && <div className="essay-selected">
      {selected.map(person => <button key={person.profileSlug} type="button" className="secondary"
        aria-label={(fr ? "Retirer " : "Remove ") + person.name + " (@" + person.profileSlug + ")"}
        onClick={() => change(selected.filter(other => other !== person))}>
        <Person person={person} /><X size={15} aria-hidden />
      </button>)}
    </div>}
    <input ref={input} name="editorSearch" type="search" role="combobox" autoComplete="off" maxLength={80}
      placeholder={full ? (fr ? "Huit collaborateurs maximum" : "Up to eight collaborators") : label}
      aria-label={label} aria-autocomplete="list" aria-expanded={expanded} disabled={full}
      aria-controls={expanded ? id : undefined}
      aria-activedescendant={expanded && matches[active] ? id + "-" + active : undefined}
      value={query} onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
      onBlur={event => {
        // Removing the suggestions on pointer-down moves the submit button
        // before the click lands. Keep the choices visible for validation.
        if (!event.relatedTarget?.closest(".essay-actions")) setOpen(false);
      }}
      onChange={event => {
        setQuery(event.target.value);
        setActive(0);
        setOpen(true);
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          setQuery("");
          setOpen(false);
          setActive(0);
        } else if (event.key === "Enter") {
          event.preventDefault();
          if (expanded && matches[active]) change([...selected, matches[active]]);
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setOpen(true);
          const step = event.key === "ArrowDown" ? 1 : -1;
          setActive(open && matches.length ? (active + step + matches.length) % matches.length : 0);
        }
      }} />
    {expanded && <div id={id} role="listbox" aria-label={label} className="essay-suggestions">
      {matches.map((person, index) => <button key={person.profileSlug} type="button" role="option"
        id={id + "-" + index} aria-selected={active === index} tabIndex={-1}
        onMouseDown={event => event.preventDefault()} onClick={() => change([...selected, person])}>
        <Person person={person} /><Plus size={16} aria-hidden />
      </button>)}
    </div>}
    {expanded && !matches.length && <p role="status" className="muted">
      {fr ? "Aucun administrateur à ajouter." : "No matching administrators to add."}
    </p>}
    <p className="muted">{fr
      ? "Les collaborateurs peuvent modifier le brouillon. Leur nom apparaît sur l’exploration dès que vous publiez leurs modifications."
      : "Collaborators can edit the draft. Their names appear on the exploration once you publish their changes."}</p>
  </details>;
}
