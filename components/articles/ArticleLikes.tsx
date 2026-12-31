"use client";

import { Heart, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { loadArticleLikes } from "./article-discussion-action";

export function ArticleLikes({ id, count, fr, withHeart, disabled }: {
  id: number; count: number; fr: boolean; withHeart: boolean; disabled?: boolean;
}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [people, setPeople] = useState<ReactNode>(null);
  useEffect(() => {
    if (!host) return;
    let active = true;
    dialog.current?.showModal();
    loadArticleLikes(id).then(list => {
      if (active) setPeople(list ?? (fr ? "Aucun profil disponible." : "No profiles available."));
    }, () => {
      if (active) setPeople(fr ? "Liste indisponible. Réessayez." : "List unavailable. Try again.");
    });
    return () => { active = false; };
  }, [host, id, fr]);
  const label = fr ? "Personnes ayant aimé cette exploration" : "People who liked this exploration";
  if (!count) return <span className="problem-favorite-count essay-likes">
    <Heart size={15} aria-label={fr ? "Mentions J’aime" : "Likes"} />0
  </span>;

  // The hero description is a paragraph. Mount the dialog outside it.
  return <>
    <button type="button" className="problem-favorite-count essay-likes" disabled={disabled}
      aria-haspopup="dialog" title={label} aria-label={label + " (" + count + ")"} onClick={event => {
        setPeople(null);
        setHost(event.currentTarget.closest<HTMLElement>(".essay-shell") ?? document.body);
      }}>
      {withHeart && <Heart size={15} aria-hidden />}{count}
    </button>
    {host && createPortal(<dialog ref={dialog} className="essay-likes-dialog" aria-labelledby={title} onClose={() => setHost(null)}>
      <span><strong id={title}>{label}</strong>
        <button type="button" className="secondary" aria-label={fr ? "Fermer" : "Close"} onClick={() => dialog.current?.close()}><X size={16} /></button>
      </span>
      <div aria-live="polite">{people ?? (fr ? "Chargement…" : "Loading…")}</div>
    </dialog>, host)}
  </>;
}
