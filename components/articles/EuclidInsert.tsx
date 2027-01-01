"use client";

import { useRef, useState } from "react";
import { Network } from "lucide-react";
import { EditorView } from "@codemirror/view";
import { euclidHref } from "@/lib/euclid-embed";
import { books } from "@/lib/euclid-tree";
import { extractMarkdownFolds } from "@/lib/markdown-folds";
import { findMarkdownCodeRanges } from "@/lib/markdown-ranges";

export function EuclidInsert({ fr }: { fr: boolean }) {
  const mapDialog = useRef<HTMLDialogElement>(null);
  const [treeBook, setTreeBook] = useState(0);
  const mapLabel = fr ? "Carte d’Euclide" : "Euclid’s map";

  function insertMap() {
    const host = mapDialog.current?.closest(".essay-composer");
    const element = Array.from(host?.querySelectorAll<HTMLElement>(".cm-editor") ?? []).find(el => !el.closest("[hidden]"));
    const view = element && EditorView.findFromDOM(element);
    if (!view) return;
    const { doc, selection } = view.state;
    // Maps are standalone blocks. Leave any fold, code sample or current
    // paragraph intact, even when the selection ends inside one of them.
    const source = doc.toString();
    const cursor = selection.main.to;
    const code = findMarkdownCodeRanges(source).find(range => cursor >= range.from && cursor < range.to);
    const line = doc.lineAt(code?.to ?? cursor);
    const fold = extractMarkdownFolds(source).folds.find(f => line.number >= f.firstLine && line.number <= f.lastLine);
    let at = fold ? doc.line(fold.lastLine).to : line.to;
    if (!fold && line.text.trim()) {
      const blank = source.indexOf("\n\n", at);
      at = blank < 0 ? doc.length : blank;
    }
    const title = treeBook ? (fr ? "Arborescence · Livre " : "Tree · Book ") + books[treeBook] : mapLabel;
    const before = at === 0 || source.slice(0, at).endsWith("\n\n") ? "" : source[at - 1] === "\n" ? "\n" : "\n\n";
    const after = at === doc.length || source.startsWith("\n\n", at) ? "" : source[at] === "\n" ? "\n" : "\n\n";
    const insert = `${before}[${title}](${euclidHref(treeBook)})${after}`;
    mapDialog.current?.close();
    view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true });
    view.focus();
  }

  return <div className="essay-map-insert">
    <button type="button" className="secondary" aria-haspopup="dialog" title={mapLabel}
      onClick={() => mapDialog.current?.showModal()}>
      <Network size={16} aria-hidden />{mapLabel}
    </button>
    <dialog ref={mapDialog} aria-label={mapLabel} onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLSelectElement) event.preventDefault();
    }}>
      <h3>{mapLabel}</h3>
      <label>{fr ? "Vue à l’ouverture" : "Initial view"}
        <select value={treeBook} onChange={event => setTreeBook(Number(event.target.value))}>
          <option value="0">{fr ? "Carte des propositions" : "Proposition map"}</option>
          {books.slice(1).map((book, i) => <option key={book} value={i + 1}>
            {(fr ? "Arborescence · Livre " : "Tree · Book ") + book}
          </option>)}
        </select>
      </label>
      <p className="meta">{fr
        ? "Le lien inséré seul dans un paragraphe devient une carte interactive dans l’aperçu et à la lecture."
        : "The link on its own line becomes an interactive map in the preview and the published article."}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="secondary" onClick={() => mapDialog.current?.close()}>{fr ? "Annuler" : "Cancel"}</button>
        <button type="button" onClick={insertMap}>{fr ? "Insérer" : "Insert"}</button>
      </div>
    </dialog>
  </div>;
}
