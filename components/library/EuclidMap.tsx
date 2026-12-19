"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Maximize, Minimize, Minus, Plus, Scan, Search, X } from "lucide-react";
import { conceptMapLabel, normalizeConceptMapSearch } from "@/lib/concept-map-text";
import type { Proposition } from "@/lib/euclid";
import { books, label } from "@/lib/euclid-tree";
import { citationPath, euclidMap, zoneBounds, type BookZone, type MapNode } from "@/lib/euclid-map";
import { useEuclidCamera } from "./useEuclidCamera";
import styles from "./EuclidMap.module.css";

type Props = {
  nodes: Proposition[];
  fr: boolean;
  selected?: string;
  select: (slug?: string) => void;
};

// A gently irregular outline around each cluster, independent of pan and zoom.
function outline(zone: BookZone) {
  const rim = Array.from({ length: 18 }, (_, i) => {
    const angle = 2 * Math.PI * i / 18;
    const r = zone.radius * (1 + .04 * Math.sin(3 * angle + zone.book) + .035 * Math.sin(5 * angle));
    return { x: zone.x + r * Math.cos(angle), y: zone.y + r * Math.sin(angle) };
  });
  const commands = rim.map((p, i) => {
    const q = rim[(i + 1) % rim.length];
    return { control: p.x + " " + p.y, end: (p.x + q.x) / 2 + " " + (p.y + q.y) / 2 };
  });
  return "M" + commands[commands.length - 1].end + commands.map(c => "Q" + c.control + " " + c.end).join("") + "Z";
}

export function EuclidMap({ nodes, fr, selected, select }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [hover, setHover] = useState<string>();
  const [full, setFull] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const resultsId = useId();
  const portrait = size.width < size.height;
  const graph = useMemo(() => euclidMap(nodes, portrait), [nodes, portrait]);
  const { view, svg, frame: fit, move, pointerEvents, dragged } = useEuclidCamera(graph.bounds, size);
  const current = selected ? graph.bySlug.get(selected) : undefined;
  const hovered = hover ? graph.bySlug.get(hover) : undefined;
  const focus = hovered ?? current;
  const book = (n: number) => (fr ? "Livre " : "Book ") + books[n];
  const title = (p: Proposition) => label(p) + " · " + conceptMapLabel(p.title);
  const term = normalizeConceptMapSearch(query);
  const location = /^(?:livre |book )?([ivx]+|\d+) (?:proposition )?(\d+)$/.exec(term);
  const matches = !term ? [] : graph.points.filter(p => location
    ? (location[1] === books[p.book].toLowerCase() || Number(location[1]) === p.book) && Number(location[2]) === p.number
    : normalizeConceptMapSearch(title(p)).includes(term) || normalizeConceptMapSearch(book(p.book)).includes(term));
  const reset = fr ? "Voir toute la carte" : "Show the whole map";
  const zoomIn = fr ? "Zoom avant" : "Zoom in";
  const zoomOut = fr ? "Zoom arrière" : "Zoom out";
  const fullscreen = full ? (fr ? "Quitter le plein écran" : "Exit full screen") : (fr ? "Plein écran" : "Full screen");
  const search = fr ? "Rechercher une proposition" : "Find a proposition";
  const ancestors = fr ? "Ascendants" : "Ancestors";

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 30 && height > 30) setSize({ width, height });
    });
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);

  function choose(node?: MapNode, locate = false) {
    setQuery("");
    setHover(undefined);
    select(node?.slug);
    if (node && locate) {
      const { scale, x, y } = view;
      const outside = Math.abs(x + node.x * scale - size.width / 2) > size.width / 2 - 30
        || Math.abs(y + node.y * scale - size.height / 2) > size.height / 2 - 30;
      if (outside || scale < .5) fit(zoneBounds(node.zone));
    }
  }

  function showAll() {
    choose();
    fit();
  }

  function showBook(zone: BookZone) {
    choose();
    fit(zoneBounds(zone));
  }

  function list(heading: string, neighbors: MapNode[], dashed: boolean) {
    return <div className={styles.neighbors}>
      <strong className={dashed ? styles.dashed : undefined}>{heading} · {neighbors.length}</strong>
      {neighbors.map(p => <button key={p.slug} type="button" title={p.title} aria-label={title(p)}
        style={{ color: p.zone.color }} onClick={() => choose(p, true)}>{label(p)}</button>)}
    </div>;
  }

  const highlighted = graph.links.filter(e => e.target === focus || e.source === focus);
  const neighbors = new Set(highlighted.flatMap(e => [e.target, e.source]));
  const showNumbers = view.scale >= .42;
  return <div className={`concept-map ${styles.frame}`} ref={frame}>
    <div className={styles.tools}>
      <div className="concept-map-search" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setQuery(""); }}>
        <Search size={16} aria-hidden />
        <input type="search" role="combobox" value={query} aria-label={search}
          placeholder={size.width < 560 ? (fr ? "Rechercher" : "Search") : search}
          aria-expanded={!!term} aria-controls={resultsId} autoComplete="off"
          aria-activedescendant={matches[active] ? resultsId + active : undefined}
          onChange={event => { setQuery(event.target.value); setActive(0); }}
          onKeyDown={event => {
            if (event.key === "Escape") setQuery("");
            if (event.key === "Enter" && matches[active]) choose(matches[active], true);
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const count = Math.min(7, matches.length);
              if (count) setActive((active + (event.key === "ArrowDown" ? 1 : -1) + count) % count);
            }
          }} />
        <ul className="concept-map-search-results" role="listbox" id={resultsId} hidden={!term}>
          {matches.slice(0, 7).map((p, i) => <li role="option" aria-selected={i === active} key={p.slug} id={resultsId + i}
            onMouseDown={e => e.preventDefault()} onClick={() => choose(p, true)}>
            <b style={{ color: p.zone.color }}>{label(p)}</b>
            <span className="concept-map-result-label">{conceptMapLabel(p.title)}</span>
          </li>)}
          {!matches.length && <li className="concept-map-search-empty">{fr ? "Aucune proposition" : "No results"}</li>}
        </ul>
      </div>
      <button type="button" className="concept-map-control" title={zoomIn} aria-label={zoomIn} onClick={() => move(1.35)}><Plus size={18}/></button>
      <button type="button" className="concept-map-control" title={zoomOut} aria-label={zoomOut} onClick={() => move(1/1.35)}><Minus size={18}/></button>
      <button type="button" className="concept-map-control concept-map-reset" title={reset} aria-label={reset} onClick={showAll}>
        <Scan size={17}/><span>{reset}</span>
      </button>
      {document.fullscreenEnabled && <button type="button" className="concept-map-control" title={fullscreen} aria-label={fullscreen}
        onClick={() => full ? document.exitFullscreen() : frame.current?.requestFullscreen()}>
        {full ? <Minimize size={17}/> : <Maximize size={17}/>}
      </button>}
    </div>
    <div className={styles.stage} ref={stage}>
      <svg ref={svg} tabIndex={0} role="group" aria-label={fr ? "Carte des propositions" : "Proposition map"}
        {...pointerEvents} onPointerLeave={() => setHover(undefined)}
        onClick={e => {
          if (dragged.current && e.detail !== 0) return;
          const el = (e.target as Element).closest("[data-node],[data-book]");
          const zone = graph.zones.find(z => z.book === Number(el?.getAttribute("data-book")));
          if (zone) showBook(zone);
          else choose(graph.bySlug.get(el?.getAttribute("data-node") ?? ""));
        }}
        onKeyDown={e => {
          const key = e.key;
          if (key === "Escape") choose();
          else if (key === "0") showAll();
          else if (key === "+" || key === "=" || key === "-") move(key === "-" ? 1 / 1.35 : 1.35);
          else if (key.startsWith("Arrow")) move(1, { x: 0, y: 0 }, {
            x: key === "ArrowLeft" ? 60 : key === "ArrowRight" ? -60 : 0,
            y: key === "ArrowUp" ? 60 : key === "ArrowDown" ? -60 : 0
          });
          else return;
          e.preventDefault();
        }}>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          {graph.zones.map(z => <path key={z.book} d={outline(z)} fill={z.fill} fillOpacity={z.fill === z.color ? .085 : .19}
            stroke={z.color} strokeOpacity={.4} vectorEffect="non-scaling-stroke" />)}
          <g className={styles.lines} opacity={focus || term ? .14 : 1}>
            {graph.links.map(({ source: a, target: b }) => <line key={a.slug + "/" + b.slug}
              x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={a.book === b.book ? a.zone.color : "#776b54"}
              opacity={a.book === b.book ? .37 : .24} />)}
          </g>
          {highlighted.map(edge => <path key={edge.source.slug + "/" + edge.target.slug} vectorEffect="non-scaling-stroke"
            d={citationPath(edge, graph.points)} fill="none" strokeWidth={2} stroke={edge.source === focus ? "#98501e" : "#236b47"}
            strokeDasharray={edge.source === focus ? "5 4" : undefined} />)}
          {graph.zones.map(z => <text key={z.book} data-book={z.book} x={z.x} y={z.y - z.radius + 31}
            className={styles.name} fill={z.color} fontSize={Math.max(28, 15 / view.scale)}>{book(z.book)}</text>)}
          {graph.points.map(p => {
            const strong = focus === p || neighbors.has(p) || matches.includes(p);
            const show = showNumbers || strong;
            return <g key={p.slug} data-node={p.slug} transform={`translate(${p.x} ${p.y})`}
              opacity={(focus || term) && !strong ? .33 : 1} className={styles.dot}
              onPointerEnter={e => { if (e.pointerType === "mouse" && !e.buttons) setHover(p.slug); }}
              onPointerLeave={() => setHover(undefined)}>
              {focus === p && <circle r={p.radius + 6} fill="none" stroke={p.zone.color} strokeWidth={3} />}
              <circle r={p.radius} fill={p.zone.fill} stroke="#fffdf6" strokeWidth={2}/>
              {show && <text fill={p.zone.numberColor} dy=".35em" fontSize={Math.min(25, Math.max(17, 11 / view.scale))}>{p.number}</text>}
              <circle r={26} fill="transparent"/>
            </g>;
          })}
        </g>
      </svg>
      {hovered && <div className={styles.tooltip}>{title(hovered)}</div>}
    </div>
    <div className={styles.key}>
      {graph.zones.map(z => <button type="button" style={{ color: z.color }} key={z.book} onClick={() => showBook(z)}>
        <i style={{ backgroundColor: z.fill }} />{book(z.book)} <span>{z.count}</span>
      </button>)}
    </div>
    {current && <section className={styles.detail} aria-live="polite">
      <div>
        <a href={"/problems/" + current.slug}>{title(current)} <ArrowUpRight size={16}/></a>
        <button type="button" aria-label={fr ? "Fermer" : "Close"} onClick={() => choose()}><X size={17}/></button>
      </div>
      {list(ancestors, graph.points.filter(p => current.cites.includes(p.slug)), true)}
      {list("Descendants", graph.points.filter(p => p.cites.includes(current.slug)), false)}
    </section>}
    <div className={styles.caption}>
      <span>{fr ? "Liens relevés dans les solutions de goldfinch" : "Links from goldfinch’s solutions"}</span>
      <span>{nodes.length} propositions · {graph.links.length} {fr ? "liens" : "links"}</span>
    </div>
  </div>;
}
