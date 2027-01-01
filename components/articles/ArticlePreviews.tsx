"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowUpRight, LoaderCircle, X } from "lucide-react";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { MarkdownInline } from "@/components/MarkdownInline";
import { cancelNavigationFeedback } from "@/components/NavigationFeedback";
import { articleLinkTarget, type ArticlePreview } from "@/lib/article-links";

type Link = { href: string; query: string; concept: boolean };
type Cache = Map<string, Promise<ArticlePreview | null>>;
type Origin = { anchor: HTMLAnchorElement; index: number };
type Panel = Origin & { links: Link[] };
type Statement = Origin & { link: Link; host: HTMLDivElement };

// Opening a concept from a statement must preserve its link in the DOM.
const PreviewMarkdown = memo(MarkdownBlock);

function articleAnchors(article: HTMLElement) {
  return Array.from(article.querySelectorAll<HTMLAnchorElement>("a[href]")).filter(a => !a.closest(".essay-preview"));
}

function loadPreview(cache: Cache, query: string) {
  const cached = cache.get(query);
  if (cached) return cached;
  const request = fetch("/api/explorations/preview?" + query, { cache: "no-store" })
    .then(async response => response.ok ? await response.json() as ArticlePreview : null)
    .catch(() => null);
  const oldest = cache.keys().next().value;
  if (cache.size >= 32 && oldest) cache.delete(oldest);
  cache.set(query, request);
  void request.then(data => { if (!data && cache.get(query) === request) cache.delete(query); });
  return request;
}

function PreviewContent({ link, cache, fr, close, back }: {
  link: Link; cache: Cache; fr: boolean; close: () => void; back?: () => void;
}) {
  const [data, setData] = useState<ArticlePreview | null>();
  useEffect(() => {
    let active = true;
    void loadPreview(cache, link.query).then(value => { if (active) setData(value); });
    return () => { active = false; };
  }, [link.query, cache]);

  const action = link.concept ? (fr ? "Voir le concept complet" : "View full concept")
    : data?.isExercise ? (fr ? "Ouvrir l’exercice" : "Open exercise") : (fr ? "Ouvrir le problème" : "Open problem");
  return <>
    <div className="essay-preview-bar">
      {back && <button type="button" aria-label={fr ? "Retour" : "Back"} onClick={back}><ArrowLeft size={18} /></button>}
      <div role="status">
        {data ? <>
          <div className="essay-eyebrow">{data.label}</div>
          <div className="essay-preview-title" lang={data.language}><MarkdownInline html={data.titleHtml} /></div>
        </> : data === null ? (fr ? "Aperçu indisponible" : "Preview unavailable")
          : <LoaderCircle size={18} aria-label={fr ? "Chargement" : "Loading"} className="essay-preview-loader" />}
      </div>
      <button type="button" aria-label={fr ? "Fermer" : "Close"} onClick={close}><X size={18} /></button>
    </div>
    <div className="essay-preview-body" lang={data?.language}>
      {data && <PreviewMarkdown html={data.bodyHtml} />}
    </div>
    {data !== undefined && <a className="essay-preview-open" href={data?.href ?? link.href}>{action}<ArrowUpRight size={15} /></a>}
  </>;
}

// Keep native dialog focus containment on small screens. Desktop readers can
// continue scrolling the article, with the preview attached to the same word.
function ConceptPanel({ anchor, children, dismiss, fr }: {
  anchor: HTMLAnchorElement; children: ReactNode; dismiss: () => void; fr: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const mobile = window.matchMedia("(max-width: 680px)");
    function position() {
      if (mobile.matches) return;
      const rect = anchor.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > innerHeight || !anchor.getClientRects().length) {
        dismiss();
        return;
      }
      const above = rect.top, below = innerHeight - rect.bottom;
      const up = below < 370 && above > below;
      const left = Math.min(innerWidth - dialog.offsetWidth - 14, Math.max(14, rect.left - 24));
      dialog.style.left = left + "px";
      dialog.style.top = up ? "auto" : rect.bottom + 9 + "px";
      dialog.style.bottom = up ? innerHeight - rect.top + 9 + "px" : "auto";
      dialog.style.maxHeight = Math.min(460, (up ? above : below) - 24) + "px";
    }
    function show() {
      dialog.close();
      dialog.removeAttribute("style");
      if (mobile.matches) dialog.showModal();
      else { dialog.show(); position(); }
    }
    function outside(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (event.target === dialog) {
        const rect = dialog.getBoundingClientRect();
        if (event.clientY < rect.top || event.clientY > rect.bottom ||
            event.clientX < rect.left || event.clientX > rect.right) dismiss();
      } else if (!dialog.contains(event.target) && !anchor.contains(event.target)) dismiss();
    }
    show();
    mobile.addEventListener("change", show);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    document.addEventListener("pointerdown", outside);
    return () => {
      mobile.removeEventListener("change", show);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      document.removeEventListener("pointerdown", outside);
      dialog.close();
    };
  }, [anchor, dismiss]);

  return createPortal(<dialog className="essay-preview essay-concept-preview" ref={ref}
    aria-label={fr ? "Aperçu du concept" : "Concept preview"} onCancel={dismiss}>
    {children}
  </dialog>, document.body);
}

function InlineStatement({ statement, children }: { statement: Statement; children: ReactNode }) {
  const { host, anchor } = statement;
  useLayoutEffect(() => {
    // Tight Markdown lists have no <p>. In that case the panel must be a
    // child of the <li>, never a sibling between two numbered items.
    const block = anchor.closest("p,li,h1,h2,h3,h4,h5,h6,table,.essay-problem,.prose-math") ?? anchor;
    if (block.matches("li")) block.append(host);
    else block.after(host);
    anchor.setAttribute("aria-expanded", "true");
    host.tabIndex = -1;
    host.className = "essay-preview essay-statement";
    host.focus({ preventScroll: true });
    const rect = host.getBoundingClientRect();
    if (rect.top < 0 || rect.top > innerHeight - 160) window.scrollBy(0, rect.top - innerHeight * 0.4);
    return () => {
      host.remove();
      anchor.removeAttribute("aria-expanded");
    };
  }, [host, anchor]);
  return createPortal(children, host);
}

function openLinkedFold(hash: string) {
  if (!hash.startsWith("#section--fold-")) return;
  const target = document.getElementById(hash.slice(1));
  if (target instanceof HTMLDetailsElement && target.matches(".essay-paper .markdown-fold")) {
    target.open = true;
  }
}

// The transient marker only enables Back after an in-text jump, never for
// a shared URL or the page arrows.
const passageKey = "mw:article-passage";
function passageLocation(url: string) {
  // The language selector can add this preference during navigation.
  const target = new URL(url);
  target.searchParams.delete("viewLanguage");
  return target.href;
}

export function ArticlePreviews({ children, language, fr, rail }: {
  children: ReactNode; language: string; fr: boolean; rail: ReactNode;
}) {
  const article = useRef<HTMLDivElement>(null);
  const [destination, setDestination] = useState("");
  useEffect(() => {
    try {
      const pending = sessionStorage.getItem(passageKey);
      sessionStorage.removeItem(passageKey);
      if (pending && pending === passageLocation(location.href) && document.referrer && new URL(document.referrer).pathname === location.pathname) {
        setDestination(pending);
      }
    } catch { /* History navigation still works without storage. */ }
    const clear = () => {
      openLinkedFold(location.hash);
      setDestination(current => current === passageLocation(location.href) ? current : "");
    };
    window.addEventListener("hashchange", clear);
    return () => window.removeEventListener("hashchange", clear);
  }, []);
  // Cross-page jumps, direct URLs and Markdown replaced on a server refresh.
  useLayoutEffect(() => { openLinkedFold(location.hash); }, [children]);
  const [cache] = useState<Cache>(() => new Map());
  const [panel, setPanel] = useState<Panel | null>(null);
  const [statement, setStatement] = useState<Statement | null>(null);
  const current = panel?.links.at(-1);
  const dismiss = useCallback(() => setPanel(null), []);

  // A server refresh (e.g. the first timezone report) can replace Markdown
  // nodes while a request is in flight. Reattach only to the same link.
  useLayoutEffect(() => {
    function reattach<T extends Origin>(origin: T): T | null {
      const anchor = articleAnchors(article.current!)[origin.index];
      return anchor?.href === origin.anchor.href ? { ...origin, anchor } : null;
    }
    if (statement && !statement.anchor.isConnected) setStatement(reattach(statement));
    if (panel && !panel.anchor.isConnected && !statement?.host.contains(panel.anchor)) setPanel(reattach(panel));
  }, [children, rail, statement, panel]);

  function close() {
    const anchor = (panel ?? statement)?.anchor;
    if (panel) setPanel(null);
    else setStatement(null);
    requestAnimationFrame(() => anchor?.focus({ preventScroll: true }));
  }
  useEffect(() => {
    if (!panel && !statement) return;
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        close();
      }
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [panel, statement]);

  function handleClick(event: MouseEvent<HTMLElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element && event.target.closest("a[href]");
    if (!(anchor instanceof HTMLAnchorElement) || anchor.matches(".essay-preview-open,[download],.missing")) return;
    const href = anchor.getAttribute("href")!;
    if (anchor.origin === location.origin && anchor.pathname === location.pathname && anchor.search === location.search) {
      openLinkedFold(anchor.hash);
    }
    if (anchor.closest(".essay-paper .prose-math") && anchor.origin === location.origin && anchor.pathname === location.pathname &&
        /^#(?:section-[a-z0-9-]+|exploration-text)$/.test(anchor.hash) && anchor.href !== location.href) {
      if (anchor.search === location.search) {
        if (document.getElementById(anchor.hash.slice(1))) setDestination(passageLocation(anchor.href));
      } else {
        try { sessionStorage.setItem(passageKey, passageLocation(anchor.href)); } catch { /* Optional. */ }
      }
      return;
    }
    const target = articleLinkTarget(href, location.origin);
    if (!target || (target.type === "problem" && anchor.closest(".essay-preview"))) return;
    event.preventDefault();
    cancelNavigationFeedback();
    const query = new URLSearchParams({ type: target.type, slug: target.slug, language: target.language ?? language }).toString();
    const link = { href, query, concept: target.type === "concept" };
    const index = articleAnchors(event.currentTarget).indexOf(anchor);
    if (link.concept) {
      if (panel && anchor.closest(".essay-concept-preview")) {
        if (current?.query !== query) setPanel({ ...panel, links: [...panel.links.slice(-15), link] });
      } else setPanel(panel?.anchor === anchor ? null : { anchor, index, links: [link] });
    } else {
      setPanel(null);
      setStatement(statement?.anchor === anchor ? null : { anchor, index, link, host: document.createElement("div") });
    }
  }

  return <div ref={article} id="exploration-text" className={rail ? "essay-reading has-rail" : "essay-reading"} onClick={handleClick}>
    {rail}
    <article lang={language} className="essay-paper">{children}</article>
    {destination && <div className="essay-return">
      <button type="button" onClick={() => {
        setDestination("");
        if (passageLocation(location.href) === destination) history.back();
      }}><ArrowLeft size={16} aria-hidden />{fr ? "Retour au passage" : "Back to passage"}</button>
      <button type="button" aria-label={fr ? "Fermer" : "Close"} onClick={() => setDestination("")}><X size={15} /></button>
    </div>}
    {statement && <InlineStatement statement={statement}>
      <PreviewContent key={statement.link.query} link={statement.link} cache={cache} fr={fr} close={close} />
    </InlineStatement>}
    {panel && current && <ConceptPanel anchor={panel.anchor} fr={fr} dismiss={dismiss}>
      <PreviewContent key={current.query} link={current} cache={cache} fr={fr} close={close}
        back={panel.links.length > 1 ? () => setPanel({ ...panel, links: panel.links.slice(0, -1) }) : undefined} />
    </ConceptPanel>}
  </div>;
}
