"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { atArticlePage } from "@/lib/article-pages";

type Props = { active: number; fr: boolean; top?: boolean } & (
  | { path: string; total: number }
  | { names: string[]; onSelect: (index: number) => void }
);

export function ArticlePagination({ active, fr, top = false, ...props }: Props) {
  const router = useRouter();
  // The links work immediately. The native picker needs its change handler.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const editing = "names" in props;
  const total = editing ? props.names.length : props.total;
  if (total < 2 && !(editing && top)) return null;

  const label = fr ? "Pages de l’exploration" : "Exploration pages";
  const position = top ? (fr ? "haut" : "top") : (fr ? "bas" : "bottom");
  const picker = editing && top ? (fr ? "Page à modifier" : "Page to edit") : (fr ? "Aller à la page" : "Go to page");
  const pageLabel = (index: number) => fr ? `Page ${index + 1} sur ${total}` : `Page ${index + 1} of ${total}`;
  const href = (path: string, index: number) => atArticlePage(path, index + 1) + "#exploration-text";

  function arrow(offset: -1 | 1) {
    const index = active + offset;
    const previous = offset === -1;
    const Icon = previous ? ChevronLeft : ChevronRight;
    const title = previous ? (fr ? "Page précédente" : "Previous page") : (fr ? "Page suivante" : "Next page");
    const icon = <Icon size={17} aria-hidden="true" />;
    if (index < 0 || index >= total) return <span aria-disabled="true">{icon}</span>;
    return editing
      ? <button type="button" className="secondary" aria-label={title} title={title} onClick={() => props.onSelect(index)}>{icon}</button>
      : <Link href={href(props.path, index) as never} aria-label={title} title={title}>{icon}</Link>;
  }

  return <nav className="pagination essay-pagination" data-position={top ? "top" : "bottom"} aria-label={label + " (" + position + ")"}>
    {total > 1 && arrow(-1)}
    {top && !editing ? <span className="pagination-status">{pageLabel(active)}</span> :
      <select className="essay-page-picker" aria-label={picker} value={active} disabled={!ready}
        onInput={event => event.stopPropagation()}
        onChange={event => {
          // A page switch must not mark the article form as edited.
          event.stopPropagation();
          const index = Number(event.currentTarget.value);
          if (editing) props.onSelect(index);
          else router.push(href(props.path, index) as never);
        }}>
        {Array.from({ length: total }, (_, i) => {
          const name = editing && props.names[i].trim();
          return <option key={i} value={i}>{pageLabel(i)}{name && " · " + name}</option>;
        })}
      </select>}
    {total > 1 && arrow(1)}
  </nav>;
}
