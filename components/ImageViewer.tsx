"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

const frame = ".reference-record-cover, .history-figure, .library-spotlight-image, .library-timeline-image, .mathematician-portrait, .library-spotlight-portrait, .library-person-card-portrait, .image-catalogue-card";
const target = `:is(${frame}, .prose-math) img`;
type Picture = {
  src: string; alt: string; credit?: string; license?: string; source?: string; details?: string;
};

function webLink(link?: string) {
  if (!link) return undefined;
  try {
    const url = new URL(link);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch { /* A credit can also be plain text. */ }
}

function pictureFor(img: HTMLImageElement): Picture {
  const box = img.closest(frame);
  const info = box?.querySelector<HTMLElement>("[data-image-info]")?.dataset;
  // A reused illustration carries its attribution in its Markdown title.
  const fields = img.title.split(" | ");
  const [credit, license, source] = fields.length === 3 ? fields : [];
  const details = info?.details ?? (fields.length === 3 ? "" : img.title);
  return {
    src: img.currentSrc || img.src,
    alt: img.alt || info?.imageAlt || "",
    credit: info?.credit || credit,
    license: info?.license || license,
    source: webLink(info?.source || source || info?.credit),
    details
  };
}

export function ImageViewer({ fr }: { fr: boolean }) {
  const [image, setImage] = useState<Picture | null>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const label = fr ? "Détails de l’image" : "Image details";

  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    function prepare(img: HTMLImageElement) {
      if (!img.matches(target) || img.closest("a, button, dialog, form, [contenteditable], .cm-editor, .jsxgraph-board, .katex, .chat-message")) return;
      img.tabIndex = 0;
      img.setAttribute("role", "button");
      img.setAttribute("aria-haspopup", "dialog");
      img.setAttribute("aria-label", img.alt ? label + " · " + img.alt : label);
      img.dataset.viewImage = "";
    }
    main.querySelectorAll<HTMLImageElement>(target).forEach(prepare);
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof HTMLImageElement) prepare(node);
        else if (node instanceof HTMLElement && node.childElementCount) node.querySelectorAll("img").forEach(prepare);
      }
    });
    observer.observe(main, { childList: true, subtree: true });
    function open(event: Event) {
      if (!(event.target instanceof HTMLImageElement) || !event.target.hasAttribute("data-view-image")) return;
      if (event instanceof KeyboardEvent && event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      setImage(pictureFor(event.target));
      modal.current?.showModal();
    }
    main.addEventListener("click", open);
    main.addEventListener("keydown", open);
    return () => {
      observer.disconnect();
      main.removeEventListener("click", open);
      main.removeEventListener("keydown", open);
    };
  }, [label]);

  return <dialog ref={modal} className="mw-image-viewer" aria-label={label} onClose={() => setImage(null)}
    onClick={event => { if (event.target === event.currentTarget) modal.current?.close(); }}>
    {image && <figure>
      <button type="button" className="secondary" aria-label={fr ? "Fermer" : "Close"} onClick={() => modal.current?.close()}><X size={18} /></button>
      <img src={image.src} alt={image.alt} />
      <figcaption>
        {image.alt && <strong>{image.alt}</strong>}
        {image.details && <p>{image.details}</p>}
        {image.credit && <p>{fr ? "Crédit" : "Credit"} · {image.credit}</p>}
        {image.license && <p>{fr ? "Licence" : "License"} · {image.license}</p>}
        {image.source && <a href={image.source} target="_blank" rel="noreferrer">Source</a>}
        {!image.details && !image.credit && !image.license && !image.source &&
          <p>{fr ? "Crédit et licence non renseignés." : "No credit or license information available."}</p>}
      </figcaption>
    </figure>}
  </dialog>;
}
