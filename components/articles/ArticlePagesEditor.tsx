"use client";

import { Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { articleChapters, articleFolds } from "@/lib/article-chapters";
import { articlePageNames } from "@/lib/article-pages";
import { articlePageLinkChanges } from "@/lib/article-page-links";
import { EuclidInsert } from "./EuclidInsert";
import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { ArticlePagination } from "./ArticlePagination";
import { browserUUID } from "@/lib/browser-uuid";
import { CONTENT_LIMITS } from "@/lib/content-limits";

type PageId = number | string;

export function ArticlePagesEditor({ initial, initialNames, start, draftKey, fr }: {
  initial: string[]; initialNames: string[]; start: number; draftKey: string; fr: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [order, setOrder] = useState<PageId[]>(() => initial.map((_, i) => i));
  const [active, setActive] = useState(start - 1);
  const [names, setNames] = useState(initialNames);
  const [renameFrom, setRenameFrom] = useState<string | null>(null);
  const pageNames = order.map((_, i) => names[i] ?? "");
  const internalName = fr ? "Nom interne de la page" : "Internal page name";
  // MarkdownEditor stores the text of each page. Keep their order under the
  // same user, article and revision key, including pages added before a reload.
  const layoutKey = "math-woods-article-pages:" + draftKey;
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(layoutKey) ?? "null");
      const ids = Array.isArray(saved) ? saved : saved?.ids;
      if (Array.isArray(ids) && ids.length && ids.length <= CONTENT_LIMITS.articlePages &&
          new Set(ids).size === ids.length && ids.every(id => typeof id === "string"
            ? /^[0-9a-f-]{36}$/.test(id) : Number.isInteger(id) && id >= 0 && id < initial.length)) {
        setOrder(ids);
        setNames(Array.isArray(saved) ? ids.map(id => initialNames[id] ?? "") : articlePageNames(saved.names, ids.length));
        setActive(Math.min(start - 1, ids.length - 1));
      }
    } catch { /* Local recovery is optional. */ }
  }, [layoutKey, initial.length, initialNames, start]);

  function saveLayout(ids: PageId[], nextNames: string[]) {
    setNames(nextNames);
    try {
      if (ids.length === initial.length && ids.every((id, i) => id === i && nextNames[i] === (initialNames[i] ?? ""))) {
        localStorage.removeItem(layoutKey);
      } else {
        localStorage.setItem(layoutKey, JSON.stringify({ ids, names: nextNames }));
      }
    } catch { /* The complete form can still be saved to the server. */ }
  }

  function rename(name: string) {
    const next = [...pageNames];
    next[active] = name;
    saveLayout(order, next);
  }

  // Read unsaved text, including hidden editors, only when opening the link picker.
  function chapters() {
    return Array.from(root.current?.querySelectorAll<HTMLElement>("[data-article-page]") ?? [], (element, i) => {
      const editor = element.querySelector<HTMLElement>(".cm-editor");
      const source = editor && EditorView.findFromDOM(editor)?.state.doc.toString();
      const folds = articleFolds(source ?? "").map(({ id, label }) => ({
        id, label: (fr ? "Bloc repliable · " : "Collapsible section · ") + label
      }));
      return [...articleChapters(source ?? ""), ...folds].map(({ id, label }) => ({
        target: i === active ? id : `page-${i + 1}-${id}`, label, page: i + 1
      }));
    }).flat();
  }

  function update(ids: PageId[], index: number) {
    setRenameFrom(null);
    const destinations = order.map(id => ids.indexOf(id) + 1);
    root.current?.querySelectorAll<HTMLElement>("[data-article-page] .cm-editor").forEach(element => {
      const view = EditorView.findFromDOM(element);
      if (!view) return;
      const changes = articlePageLinkChanges(view.state.doc.toString(), destinations);
      // Page moves are outside the undo history of any individual text editor.
      if (changes.length) view.dispatch({ changes, annotations: Transaction.addToHistory.of(false) });
    });
    setOrder(ids);
    setActive(index);
    saveLayout(ids, ids.map(id => names[order.indexOf(id)] ?? ""));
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
    if (!window.confirm(fr
      ? `Supprimer la page ${active + 1} et son texte ? Les liens vers cette page deviendront du texte simple.`
      : `Delete page ${active + 1} and its text? Links to this page will become plain text.`)) return;
    const ids = order.filter((_, i) => i !== active);
    update(ids, Math.min(active, ids.length - 1));
  }

  function showPage(index: number) {
    setRenameFrom(null);
    setActive(index);
  }

  function showFromBottom(index: number) {
    showPage(index);
    requestAnimationFrame(() => {
      root.current?.querySelector<HTMLSelectElement>(".essay-page-tools .essay-page-picker")?.focus({ preventScroll: true });
      root.current?.scrollIntoView({ block: "start" });
    });
  }

  const naming = renameFrom !== null;
  const renameLabel = naming ? (fr ? "Valider le nom" : "Confirm name") : (fr ? "Renommer cette page" : "Rename this page");
  const hint = fr ? "Visible uniquement dans l’éditeur" : "Only visible in the editor";
  const addLabel = fr ? "Ajouter une page" : "Add a page";
  const discard = fr ? "Supprimer cette page" : "Delete this page";
  return <div ref={root} className="essay-composer">
    <div className="essay-page-tools">
      <div className="essay-page-choice">
        {naming ? <input type="text" className="essay-page-name" value={pageNames[active] ?? ""}
          placeholder={internalName} aria-label={internalName} autoComplete="off" title={hint}
          maxLength={CONTENT_LIMITS.articlePageName} autoFocus onFocus={event => event.currentTarget.select()}
          onChange={event => rename(event.currentTarget.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
            event.preventDefault();
            if (event.key === "Escape") rename(renameFrom);
            setRenameFrom(null);
          }} /> :
          <ArticlePagination active={active} fr={fr} names={pageNames} onSelect={showPage} top />}
        <button type="button" className="secondary" aria-label={renameLabel}
          title={naming ? renameLabel : renameLabel + " · " + hint}
          onClick={() => setRenameFrom(naming ? null : pageNames[active])}>
          {naming ? <Check size={16} aria-hidden="true" /> : <Pencil size={16} aria-hidden="true" />}
        </button>
      </div>
      <input type="hidden" name="activePage" value={active + 1} />
      {order.length > 1 && <div className="essay-page-buttons">
        <select aria-label={fr ? "Déplacer cette page" : "Move this page"} value=""
          onChange={event => move(Number(event.currentTarget.value))}>
          <option value="" disabled>{fr ? "Déplacer…" : "Move…"}</option>
          {order.map((id, i) => <option key={id} value={i} disabled={i === active}>
            {fr ? `En position ${i + 1}` : `To position ${i + 1}`}
            {pageNames[i].trim() && " · " + pageNames[i].trim()}
          </option>)}
        </select>
        <button type="button" className="secondary" onClick={remove} aria-label={discard} title={discard}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>}
      {order.length < CONTENT_LIMITS.articlePages ?
        <button type="button" className="secondary" onClick={add} aria-label={addLabel} title={addLabel}>
          <Plus size={16} aria-hidden="true" /><span>{addLabel}</span>
        </button> :
        <span className="muted text-sm">{fr ? "Nombre maximal de pages atteint" : "Page limit reached"}</span>}
      <EuclidInsert fr={fr} />
    </div>
    {/* Keep editor instances and their undo stacks attached to the page, not its position. */}
    {order.map((id, i) => <div key={id} data-article-page hidden={i !== active}>
      <input type="hidden" name="pageName" value={pageNames[i]} />
      <MarkdownEditor mode="prose" name="bodyMarkdown" initialValue={typeof id === "number" ? initial[id] : ""}
        draftKey={id === 0 ? draftKey : draftKey + ":" + id} required={false}
        articlePages={{ current: i + 1, names: pageNames, chapters }}
        ariaLabel={fr ? `Texte de l’exploration, page ${i + 1}` : `Exploration text, page ${i + 1}`}
        maxLength={CONTENT_LIMITS.markdown} minHeight="24rem" />
    </div>)}
    <ArticlePagination active={active} fr={fr} names={pageNames} onSelect={showFromBottom} />
  </div>;
}
