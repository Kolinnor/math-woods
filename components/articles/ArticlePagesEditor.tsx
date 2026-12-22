"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { browserUUID } from "@/lib/browser-uuid";
import { CONTENT_LIMITS } from "@/lib/content-limits";

type PageId = number | string;

export function ArticlePagesEditor({ initial, start, draftKey, fr }: {
  initial: string[]; start: number; draftKey: string; fr: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [order, setOrder] = useState<PageId[]>(() => initial.map((_, i) => i));
  const [active, setActive] = useState(start - 1);
  // MarkdownEditor stores the text of each page. Keep their order under the
  // same user, article and revision key, including pages added before a reload.
  const layoutKey = "math-woods-article-pages:" + draftKey;
  useEffect(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(layoutKey) ?? "null");
      if (Array.isArray(ids) && ids.length && ids.length <= CONTENT_LIMITS.articlePages &&
          new Set(ids).size === ids.length && ids.every(id => typeof id === "string"
            ? /^[0-9a-f-]{36}$/.test(id) : Number.isInteger(id) && id >= 0 && id < initial.length)) {
        setOrder(ids);
        setActive(Math.min(start - 1, ids.length - 1));
      }
    } catch { /* Local recovery is optional. */ }
  }, [layoutKey, initial.length, start]);

  function update(ids: PageId[], index: number) {
    setOrder(ids);
    setActive(index);
    try {
      if (ids.length === initial.length && ids.every((id, i) => id === i)) localStorage.removeItem(layoutKey);
      else localStorage.setItem(layoutKey, JSON.stringify(ids));
    } catch { /* The complete form can still be saved to the server. */ }
    root.current?.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function add() {
    const ids = [...order];
    ids.splice(active + 1, 0, browserUUID());
    update(ids, active + 1);
  }
  function move(to: number) {
    const ids = [...order];
    const [page] = ids.splice(active, 1);
    ids.splice(to, 0, page);
    update(ids, to);
  }
  function remove() {
    if (!window.confirm(fr ? `Supprimer la page ${active + 1} et son texte ?` : `Delete page ${active + 1} and its text?`)) return;
    const ids = order.filter((_, i) => i !== active);
    update(ids, Math.min(active, ids.length - 1));
  }

  const discard = fr ? "Supprimer cette page" : "Delete this page";
  return <div ref={root} className="essay-composer">
    <div className="essay-page-tools">
      <select aria-label={fr ? "Page à modifier" : "Page to edit"} value={active}
        onInput={event => event.stopPropagation()}
        onChange={event => { event.stopPropagation(); setActive(Number(event.currentTarget.value)); }}>
        {order.map((id, i) => <option key={id} value={i}>
          {fr ? `Page ${i + 1} sur ${order.length}` : `Page ${i + 1} of ${order.length}`}
        </option>)}
      </select>
      <input type="hidden" name="activePage" value={active + 1} />
      {order.length > 1 && <div className="essay-page-buttons">
        <select aria-label={fr ? "Déplacer cette page" : "Move this page"} value=""
          onChange={event => move(Number(event.currentTarget.value))}>
          <option value="" disabled>{fr ? "Déplacer…" : "Move…"}</option>
          {order.map((id, i) => <option key={id} value={i} disabled={i === active}>
            {fr ? `En position ${i + 1}` : `To position ${i + 1}`}
          </option>)}
        </select>
        <button type="button" className="secondary" onClick={remove} aria-label={discard} title={discard}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>}
      {order.length < CONTENT_LIMITS.articlePages ?
        <button type="button" className="secondary" onClick={add}>
          <Plus size={16} aria-hidden="true" />{fr ? "Ajouter une page" : "Add a page"}
        </button> :
        <span className="muted text-sm">{fr ? "Nombre maximal de pages atteint" : "Page limit reached"}</span>}
    </div>
    {/* Keep editor instances and their undo stacks attached to the page, not its position. */}
    {order.map((id, i) => <div key={id} hidden={i !== active}>
      <MarkdownEditor name="bodyMarkdown" initialValue={typeof id === "number" ? initial[id] : ""}
        draftKey={id === 0 ? draftKey : draftKey + ":" + id} required={false}
        ariaLabel={fr ? `Texte de l’exploration, page ${i + 1}` : `Exploration text, page ${i + 1}`}
        maxLength={CONTENT_LIMITS.markdown} minHeight="24rem" />
    </div>)}
  </div>;
}
