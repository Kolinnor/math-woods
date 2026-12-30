"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import { decodeFigure, imageSourceUrl, legacyImageInfo } from "@/lib/markdown-images";
import { useImageSources } from "./markdown/useImageSources";
import { ZoomImage } from "./ZoomImage";

// The site-wide viewer only needs KaTeX when opening a mathematical caption.
const MathCaption = lazy(async () => {
  const { figureCaptionHtml } = await import("@/lib/figure-caption");
  return { default: function Caption({ text }: { text: string }) {
    return <span dangerouslySetInnerHTML={{ __html: figureCaptionHtml(text) }} />;
  } };
});

const frame = ".reference-record-cover, .history-figure, .library-spotlight-image, .library-timeline-image, .mathematician-portrait, .library-spotlight-portrait, .library-person-card-portrait, .image-catalogue-card";
const target = `:is(${frame}, .prose-math) img`;
const exclude = "a, button, dialog, form, [contenteditable], .cm-editor, .jsxgraph-board, .katex, .chat-message, .tikz-output";
const group = ".essay-paper, .problem-statement, .concept-reading-surface, .proof-card, .discussion-post-body, .discussion-solution-body, .image-catalogue";

function pictureFor(img: HTMLImageElement) {
  const box = img.closest(frame);
  const info = box?.querySelector<HTMLElement>("[data-image-info]")?.dataset;
  const legacy = legacyImageInfo(img.title);
  const options = decodeFigure(img.dataset.mwFigure);
  // Use the rendered nodes so language, revision and exploration page URLs
  // match the article, even for captions visible only in this dialog.
  const figure = img.closest(".mw-figure");
  const caption = figure?.querySelector<HTMLElement>(".mw-viewer-caption") ?? figure?.querySelector<HTMLElement>(".mw-figure-caption");
  return {
    src: img.currentSrc || img.src,
    alt: img.alt || info?.imageAlt || "",
    renderedCaption: caption,
    caption: caption ? undefined : options?.caption ?? (box ? img.alt : undefined),
    number: caption?.hidden ? figure?.querySelector(".mw-figure-caption > strong")?.textContent : undefined,
    details: info?.details ?? legacy.details,
    credit: options?.credit || info?.credit || legacy.credit,
    license: options?.license || info?.license || legacy.license,
    source: options?.source || imageSourceUrl(info?.source || info?.credit) || legacy.source,
    reference: options?.reference, page: options?.page, location: options?.location
  };
}

type Gallery = { items: ReturnType<typeof pictureFor>[]; index: number };

export function ImageViewer({ fr }: { fr: boolean }) {
  const [gallery, show] = useState<Gallery | null>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const label = fr ? "Détails de l’image" : "Image details";
  const image = gallery?.items[gallery.index];
  const book = useImageSources(image?.reference)?.data?.book;
  const page = book?.pages.find(p => p.id === image?.page);
  function move(delta: number) {
    show(old => old && ({ ...old, index: (old.index + delta + old.items.length) % old.items.length }));
  }

  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    let opener: HTMLElement | null = null;
    function prepare(img: HTMLImageElement) {
      if (!img.matches(target) || img.closest(exclude)) return;
      img.tabIndex = 0;
      img.setAttribute("role", "button");
      img.setAttribute("aria-haspopup", "dialog");
      img.setAttribute("aria-label", img.alt ? label + " · " + img.alt : label);
      img.dataset.viewImage = "";
    }
    main.querySelectorAll<HTMLImageElement>(target).forEach(prepare);
    const observer = new MutationObserver(records => {
      if (opener && !opener.isConnected) { modal.current?.close(); opener = null; }
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof HTMLImageElement) prepare(node);
        else if (node instanceof HTMLElement && node.childElementCount) node.querySelectorAll("img").forEach(prepare);
      }
    });
    observer.observe(main, { childList: true, subtree: true });
    function open(event: Event) {
      const element = event.target;
      if (!(element instanceof HTMLElement)) return;
      if (event instanceof KeyboardEvent && event.key !== "Enter" && event.key !== " ") return;
      const link = element.closest<HTMLAnchorElement>('a[href^="#mw-figure-"]');
      const scope = element.closest(group) ?? element.closest(".prose-math") ?? element.closest(frame);
      if (!scope) return;
      const img = link && /^#mw-figure-[a-z0-9-]{8,48}$/.test(link.hash)
        ? (link.closest(".prose-math")?.querySelector<HTMLImageElement>(link.hash + " > img") ??
          scope.querySelector<HTMLImageElement>(link.hash + " > img")) : element;
      if (!(img instanceof HTMLImageElement) || !img.hasAttribute("data-view-image") || img.closest(exclude)) return;
      event.preventDefault();
      opener = link ?? img;
      const images = Array.from(scope.querySelectorAll<HTMLImageElement>("img[data-view-image]"))
        .filter(item => item === img || (item.getClientRects().length && !item.closest(exclude) &&
          item.closest(group) === img.closest(group)));
      const index = images.indexOf(img);
      if (index < 0) return;
      show({ items: images.map(pictureFor), index });
      modal.current?.showModal();
      requestAnimationFrame(() => closer.current?.focus({ preventScroll: true }));
    }
    main.addEventListener("click", open);
    main.addEventListener("keydown", open);
    return () => {
      observer.disconnect();
      main.removeEventListener("click", open);
      main.removeEventListener("keydown", open);
    };
  }, [label]);

  const many = gallery && gallery.items.length > 1;
  return <dialog ref={modal} className="mw-image-viewer" aria-label={label} onClose={() => show(null)}
    onKeyDown={event => {
      if (many && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
        event.preventDefault();
        move(event.key === "ArrowRight" ? 1 : -1);
      }
    }}
    onClick={event => { if (event.target === event.currentTarget) modal.current?.close(); }}>
    {gallery && image && <figure>
      <button ref={closer} type="button" className="secondary mw-image-close"
        aria-label={fr ? "Fermer" : "Close"} onClick={() => modal.current?.close()}><X size={18} /></button>
      <ZoomImage key={gallery.index} src={image.src} alt={image.alt} fr={fr} move={move} />
      {many && <div className="mw-image-pages">
        <button type="button" className="secondary" aria-label={fr ? "Image précédente" : "Previous image"}
          onClick={() => move(-1)}><ChevronLeft size={18} /></button>
        <span aria-live="polite">{gallery.index + 1} / {gallery.items.length}</span>
        <button type="button" className="secondary" aria-label={fr ? "Image suivante" : "Next image"}
          onClick={() => move(1)}><ChevronRight size={18} /></button>
      </div>}
      {(image.renderedCaption || image.caption || image.number || image.details || image.credit || image.license || image.source || image.location || book) &&
        <figcaption>
          {image.number && <strong>{image.number} · </strong>}
          {image.renderedCaption && <span ref={node => {
            if (node) node.replaceChildren(...Array.from(image.renderedCaption!.childNodes, child => child.cloneNode(true)));
          }} />}
          {image.caption && (/[$\\]/.test(image.caption)
            ? <Suspense fallback={image.caption}><MathCaption text={image.caption} /></Suspense>
            : <span>{image.caption}</span>)}
          {image.details && <p>{image.details}</p>}
          {image.credit && <p>{fr ? "Crédit" : "Credit"} · {image.credit}</p>}
          {image.license && <p>{fr ? "Licence" : "License"} · {image.license}</p>}
          {(book || image.location) && <p>{book && <a href={page?.href || book.href} target="_blank" rel="noreferrer">
            {book.title}{page && " · " + page.title}</a>}{book && image.location && " · "}{image.location}</p>}
          {image.source && <a href={image.source} target="_blank" rel="noreferrer">Source <ExternalLink size={13} /></a>}
        </figcaption>}
    </figure>}
  </dialog>;
}
