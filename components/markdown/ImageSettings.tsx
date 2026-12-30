"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { browserUUID } from "@/lib/browser-uuid";
import { figureCaptionHtml } from "@/lib/figure-caption";
import { horizontalPosition, imageSourceUrl, isWrapped, MAX_WRAP_WIDTH, wrapFigure, type FigureOptions, type Placement } from "@/lib/markdown-images";
import { useImageSources } from "./useImageSources";

function PlacementIcon({ side }: { side: Placement }) {
  const inline = side === "inline";
  const x = side === "left" ? 1 : side === "right" ? 23 : 12;
  const lines = side === "left" ? "M16 3H34M16 8H34M16 13H29M1 18H33"
    : side === "right" ? "M1 3H19M1 8H19M1 13H15M1 18H33"
    : inline ? "M1 3H34M1 10H9M26 10H34M1 18H30" : "M1 2H34M1 19H34";
  return <svg viewBox="0 0 35 21" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
    <rect x={x} y={inline ? 6 : side === "center" ? 5 : 2} width={11} height={inline ? 8 : 11} rx="1.2" fill="currentColor" fillOpacity=".16" />
    <path d={lines} strokeLinecap="round" />
  </svg>;
}

export type ImageEdit = {
  alt: string; width: number; options: FigureOptions;
  apply: (options: FigureOptions, width: number, alt: string) => boolean;
};

export function ImageSettings({ edit, fr, close }: { edit: ImageEdit; fr: boolean; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [values, set] = useState(edit.options);
  const [alt, setAlt] = useState(edit.alt);
  const [width, setWidth] = useState(isWrapped(edit.options) ? Math.min(edit.width, MAX_WRAP_WIDTH) : edit.width);
  const [query, search] = useState("");
  const [error, fail] = useState("");
  const [clipboard, copied] = useState<"ok" | "manual">();
  const result = useImageSources(values.reference, query, true);
  const book = result?.data?.book;
  const [library, allow] = useState(false);
  useEffect(() => { if (result?.data) allow(result.data.allowed); }, [result]);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const choices = [
    ["left", fr ? "Gauche" : "Left"],
    ["center", fr ? "Centre" : "Center"],
    ["right", fr ? "Droite" : "Right"],
    ["inline", fr ? "En ligne" : "Inline"]
  ] as const;
  const placement = values.placement ?? "center";
  function place(next: Placement) {
    if (next === "inline" && width > 25) setWidth(15);
    else if ((next === "left" || next === "right") && width > MAX_WRAP_WIDTH) setWidth(38);
    set({ ...values, placement: next, inset: undefined, rows: undefined });
  }
  const link = "[figure](#mw-figure-" + values.key + ")";
  function field(key: "caption" | "credit" | "license" | "source" | "location", label: string, placeholder?: string) {
    return <label>{label}<input type={key === "source" ? "url" : "text"} placeholder={placeholder}
      value={values[key] ?? ""} maxLength={key === "caption" ? 600 : key === "source" ? 2048 : 240}
      onChange={event => set({ ...values, [key]: event.target.value })} /></label>;
  }
  return createPortal(<dialog className="mw-image-settings" ref={dialog} aria-label={fr ? "Réglages de l’image" : "Image settings"}
    onCancel={e => { e.preventDefault(); close(); }} onClick={e => {
      e.stopPropagation();
      if (e.target === e.currentTarget) close();
    }} onKeyDown={e => e.stopPropagation()}>
    <form onSubmit={e => {
      e.preventDefault();
      e.stopPropagation();
      if (values.source?.trim() && !imageSourceUrl(values.source.trim())) {
        fail(fr ? "Utilisez une adresse http ou https." : "Use an http or https address.");
        return;
      }
      if (!edit.apply({ ...values, placement }, width, alt)) {
        fail(fr ? "L’image a changé. Rouvrez ses réglages." : "The image changed. Reopen its settings.");
        return;
      }
      close();
    }}>
      <header><strong>{fr ? "Réglages de l’image" : "Image settings"}</strong>
        <button type="button" className="secondary" aria-label={fr ? "Fermer" : "Close"} onClick={close}><X size={17} /></button>
      </header>
      <div className="mw-figure-choices" role="group" aria-label={fr ? "Disposition" : "Placement"}>
        {choices.map(([value, label]) => <button key={value} type="button" className="secondary"
          aria-pressed={placement === value} onClick={() => place(value)}><PlacementIcon side={value} />{label}</button>)}
      </div>
      {isWrapped(values) && <>
        <label className="mw-figure-range">{fr ? "Position horizontale" : "Horizontal position"}
          <input type="range" min="0" max="100" step="1" value={horizontalPosition(values)}
            onChange={e => set(wrapFigure(values, Number(e.target.value)))} />
          <span>{Math.round(horizontalPosition(values))} %</span>
        </label>
        <small>{fr
          ? "Glissez l’image dans le texte pour la placer. Le texte passe du côté le plus large. Sur petit écran, l’image est centrée."
          : "Drag the image into position. Text wraps on the wider side. Narrow screens show the image centered."}</small>
      </>}
      <label className="mw-figure-range">{fr ? "Largeur" : "Width"}
        <input type="range" min="5" max={isWrapped(values) ? MAX_WRAP_WIDTH : 100} step="1" value={width} onChange={e => setWidth(Number(e.target.value))} />
        <span>{width} %</span>
      </label>
      {field("caption", fr ? "Légende" : "Caption", fr ? "Ex. Le triangle $ABC$" : "E.g. Triangle $ABC$")}
      {values.caption && <>
        <div className="mw-figure-sample" dangerouslySetInnerHTML={{ __html: figureCaptionHtml(values.caption) }} />
        <label className="mw-figure-check"><input type="checkbox" checked={!values.hideCaption}
          onChange={e => set({ ...values, hideCaption: !e.target.checked })} />
          {fr ? "Afficher la légende sous l’image" : "Show caption below the image"}</label>
      </>}
      <label className="mw-figure-check"><input type="checkbox" checked={Boolean(values.key)}
        onChange={e => { copied(undefined); set({ ...values, key: e.target.checked ? edit.options.key || browserUUID() : undefined }); }} />
        {fr ? "Numéroter cette figure" : "Number this figure"}</label>
      {values.key && <div className="mw-figure-reference">
        <button type="button" className="secondary" onClick={async () => {
          try { await navigator.clipboard.writeText(link); copied("ok"); } catch { copied("manual"); }
        }}>{fr ? "Copier le renvoi" : "Copy figure link"}</button>
        <small role="status">{clipboard === "ok"
          ? (fr ? "Renvoi copié. Appliquez puis collez-le dans votre texte." : "Link copied. Apply, then paste it in your text.")
          : (fr ? "Le numéro suit l’ordre des figures dans ce texte." : "Numbers follow the order of the figures in this text.")}</small>
        {clipboard === "manual" && <input readOnly aria-label={fr ? "Renvoi" : "Figure link"} value={link} onFocus={e => e.target.select()} />}
      </div>}
      <details open={Boolean(edit.options.credit || edit.options.source || edit.options.license || edit.options.reference)}>
        <summary>{fr ? "Source et crédits" : "Source and credits"}</summary>
        <div className="mw-figure-fields">
          {field("credit", fr ? "Auteur ou crédit" : "Author or credit")}
          {field("source", fr ? "Lien vers la source" : "Source link", "https://…")}
          {field("license", fr ? "Licence" : "License")}
          {library && <div className="mw-figure-library">
            {values.reference ? <>
              <div>{book?.title ?? (!result ? "…" : fr ? "Référence indisponible" : "Reference unavailable")}</div>
              {book && book.pages.length > 0 && <label>{fr ? "Page de la bibliothèque" : "Library page"}
                <select value={values.page ?? ""} onChange={e => set({ ...values, page: Number(e.target.value) || undefined })}>
                  <option value="">{fr ? "Ouvrage entier" : "Whole work"}</option>
                  {book.pages.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </label>}
              <button type="button" className="secondary" onClick={() => set({ ...values, reference: undefined, page: undefined })}>
                {fr ? "Détacher l’ouvrage" : "Unlink work"}</button>
            </> : <>
              <label>{fr ? "Chercher dans la bibliothèque" : "Search the library"}
                <input type="search" maxLength={100} value={query} onChange={e => search(e.target.value)} />
              </label>
              <div className="mw-figure-results">
                {result?.data?.results?.map(r => <button className="secondary" key={r.id} type="button"
                  onClick={() => { search(""); set({ ...values, reference: r.id }); }}>
                  {r.title}{r.info && <small>{r.info}</small>}</button>)}
                {query.trim().length >= 2 && result?.data?.results?.length === 0 && <small>{fr ? "Aucun résultat" : "No results"}</small>}
              </div>
            </>}
          </div>}
          {result?.failed && <small>{fr ? "Bibliothèque indisponible." : "Library unavailable."}</small>}
          {field("location", fr ? "Page ou passage" : "Page or passage", "p. 42")}
        </div>
      </details>
      <label>{fr ? "Texte alternatif" : "Alternative text"}
        <input value={alt} onChange={event => setAlt(event.target.value)} /></label>
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" className="secondary" onClick={close}>{fr ? "Annuler" : "Cancel"}</button>
        <button type="submit">{fr ? "Appliquer" : "Apply"}</button></footer>
    </form>
  </dialog>, document.body);
}
