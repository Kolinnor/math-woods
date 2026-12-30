"use client";

import { useEffect, useRef, useState } from "react";
import { stepsFromMarkdown, type HikeStep } from "@/lib/hike";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import { ArticlePagesEditor } from "./ArticlePagesEditor";
import { HikeEditor } from "./HikeEditor";

type Format = "pages" | "hike";

// An exploration is either an article, read page after page, or a hike. The first time the
// author switches, the text is carried over. The other form stays there until the next save.
export function ArticleTextEditor({ canChooseFormat, pages, pageNames, steps, start, draftKey, fr }: {
  canChooseFormat: boolean;
  pages: string[]; pageNames: string[]; steps: HikeStep[]; start: number; draftKey: string; fr: boolean;
}) {
  const saved: Format = steps.length ? "hike" : "pages";
  const root = useRef<HTMLDivElement>(null);
  const [format, setFormat] = useState<Format>(saved);
  const [texts, setTexts] = useState<{ pages?: string[]; hike?: HikeStep[] }>(steps.length ? { hike: steps } : { pages });
  const storageKey = "math-woods:article-format:" + draftKey;

  function choose(next: Format) {
    setFormat(next);
    try {
      if (next === saved) localStorage.removeItem(storageKey); else localStorage.setItem(storageKey, next);
    } catch { /* Local recovery is optional. */ }
    if (texts[next]) return;
    const data = new FormData(root.current!.closest("form")!), values = (name: string) => data.getAll(name).map(String);
    if (next === "hike") {
      const written = values("bodyMarkdown").some(text => text.trim()) ? values("bodyMarkdown") : pages;
      setTexts({ ...texts, hike: stepsFromMarkdown(written.join("\n\n")) });
    } else {
      const bodies = values("stepBody");
      const written = values("stepTitle").map((title, i) => [title.trim() && "## " + title.trim(), bodies[i].trim()].filter(Boolean).join("\n\n"));
      setTexts({ ...texts, pages: written.length > CONTENT_LIMITS.articlePages ? [written.join("\n\n")] : written });
    }
  }
  useEffect(() => {
    if (!canChooseFormat) return;
    try {
      const recovered = localStorage.getItem(storageKey);
      if (recovered !== saved && (recovered === "pages" || recovered === "hike")) choose(recovered);
    } catch { /* Local recovery is optional. */ }
    // Only when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const options: [Format, string, string][] = [
    ["pages", fr ? "Article" : "Article", fr ? "Une ou plusieurs pages, lues dans l’ordre." : "One or several pages, read in order."],
    ["hike", fr ? "Randonnée" : "Hike", fr ? "Des étapes reliées par des chemins, avec une progression." : "Steps linked by paths, with saved progress."]
  ];
  return <div ref={root} className="essay-form-text" data-format={format}>
    {canChooseFormat && <fieldset className="essay-format">
      <legend>{fr ? "Forme de l’exploration" : "Form of the exploration"}</legend>
      {options.map(([value, label, help]) => <label key={value}>
        <input type="radio" name="format" value={value} checked={format === value} onChange={() => choose(value)} />
        <span>{label}<small>{help}</small></span>
      </label>)}
      {format !== saved && <p className="muted" role="status">{format === "hike"
        ? (fr ? "Votre texte a été repris : chaque titre principal est devenu une étape. Seule la randonnée sera enregistrée."
          : "Your text was carried over: each main heading became a step. Only the hike will be saved.")
        : (fr ? "Vos étapes ont été reprises dans l’ordre, sans les chemins ni les difficultés. Seul l’article sera enregistré."
          : "Your steps were carried over in order, without paths or difficulties. Only the article will be saved.")}</p>}
    </fieldset>}
    {texts.pages && <div hidden={format !== "pages"}><ArticlePagesEditor initial={texts.pages.length ? texts.pages : [""]} initialNames={pageNames} start={start} draftKey={draftKey + ":text"} fr={fr} /></div>}
    {texts.hike && <div className="essay-form-text" hidden={format !== "hike"}><HikeEditor initial={texts.hike} draftKey={draftKey} fr={fr} /></div>}
  </div>;
}
