"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Network, Undo2 } from "lucide-react";
import type { Proposition } from "@/lib/euclid";
import { books, generations, label } from "@/lib/euclid-tree";
import { EuclidMap } from "./EuclidMap";
import styles from "./EuclidTree.module.css";

type Props = { fr: boolean; initialBook: number; initialTree?: boolean; anchor?: string };

export function EuclidTree({ fr, initialBook, initialTree = false, anchor = "carte-propositions" }: Props) {
  const panel = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [nodes, setNodes] = useState<Proposition[]>();
  const [failed, setFailed] = useState(false);
  const [detail, setDetail] = useState(initialTree);
  const [selected, setSelected] = useState<string>();

  useEffect(() => {
    function openFromLink() {
      if (panel.current && window.location.hash === "#" + panel.current.id) panel.current.open = true;
    }
    openFromLink();
    window.addEventListener("hashchange", openFromLink);
    return () => window.removeEventListener("hashchange", openFromLink);
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch("/api/library/euclid", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setNodes(data);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [open]);

  return (
    <details id={anchor} ref={panel} className={styles.tree} onToggle={event => {
      setOpen(event.currentTarget.open);
      if (!event.currentTarget.open) {
        setFailed(false);
        setNodes(undefined);
        setDetail(initialTree);
        setSelected(undefined);
      }
    }}>
      <summary>
        <Network size={20} aria-hidden />
        <span>{initialTree
          ? (fr ? "Arborescence des propositions · Livre " : "Proposition tree · Book ") + books[initialBook]
          : fr ? "Carte des propositions" : "Proposition map"}</span>
        <ChevronDown size={18} aria-hidden />
      </summary>
      {open && (nodes?.length ? <>
        <div className={styles.switcher}>
          <button type="button" aria-pressed={!detail} onClick={() => setDetail(false)}>{fr ? "Carte" : "Map"}</button>
          <button type="button" aria-pressed={detail} onClick={() => setDetail(true)}>{fr ? "Arborescence" : "Tree"}</button>
        </div>
        {!detail ? <EuclidMap nodes={nodes} fr={fr} selected={selected} select={setSelected} />
          : initialTree && !selected && !nodes.some(node => node.book === initialBook)
            ? <p role="status">{fr ? "Aucune proposition disponible pour ce livre." : "No propositions available for this book."}</p>
            : <Diagram nodes={nodes} fr={fr} initialBook={initialBook} selected={selected} selectNode={setSelected} />}
      </> :
        <p role="status">{failed
          ? (fr ? "Impossible de charger l’arborescence." : "Could not load the tree.")
          : nodes ? (fr ? "Aucune proposition à afficher." : "No propositions to display.")
          : (fr ? "Chargement…" : "Loading…")}</p>)}
    </details>
  );
}

function Diagram({ nodes, fr, initialBook, selected, selectNode }: Props & {
  nodes: Proposition[]; selected?: string; selectNode: (slug: string) => void;
}) {
  const [trail, setTrail] = useState(() => [
    nodes.find(p => p.slug === selected)
    ?? nodes.find(p => p.book === initialBook && p.number === (initialBook === 1 ? 2 : 1))
    ?? nodes.find(p => p.book === initialBook) ?? nodes[0]
  ]);
  const [depth, setDepth] = useState(1);
  const [width, setWidth] = useState(0);
  const [highlight, setHighlight] = useState<string>();
  const focus = trail[trail.length - 1];
  useEffect(() => { selectNode(focus.slug); }, [focus, selectNode]);
  const index = nodes.indexOf(focus);
  const [ancestors, descendants] = useMemo(() =>
    [true, false].map(up => generations(nodes, focus, up, depth || nodes.length)), [nodes, focus, depth]);
  const columns = Math.max(1, ...[...ancestors, ...descendants].map(r => r.row.length));
  // Only the widest generations need horizontal scrolling. Keep the others near the focus.
  const graphWidth = depth === 1 ? width : Math.max(width, columns * 65);
  const rowWidth = (count: number) => depth === 1 ? width : Math.max(count * 65, Math.min(width, count * 220));
  const position = (i: number, count: number) =>
    50 + ((i + 0.5) / count - 0.5) * 100 * rowWidth(count) / Math.max(1, graphWidth);
  const viewport = useRef<HTMLDivElement>(null);
  const center = useRef<HTMLDivElement>(null);

  function visit(node: Proposition) {
    setHighlight(undefined);
    setTrail(current => [...current.slice(-49), node]);
  }

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const box = viewport.current!;
    const current = center.current!;
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
    box.scrollTop = current.offsetTop - (box.clientHeight - current.offsetHeight) / 2;
  }, [focus, depth, width]);

  const previous = fr ? "Proposition précédente" : "Previous proposition";
  const next = fr ? "Proposition suivante" : "Next proposition";
  const back = fr ? "Revenir à la proposition précédente" : "Go back";
  const from = fr ? "Ascendants" : "Ancestors";
  const to = "Descendants";

  function branches(rows: ReturnType<typeof generations>, above: boolean) {
    const name = above ? from : to;
    if (!rows.length) return <p className={styles.empty}>{above
      ? (fr ? "Aucun ascendant direct" : "No direct ancestors")
      : (fr ? "Aucun descendant direct" : "No direct descendants")}</p>;
    return (
      <div role="group" aria-label={name} className={above ? styles.above : styles.below}>
        {rows.map(({ level, row, innerCount }) => {
          // On narrow screens give a large fan of direct links a shared vertical spine.
          const stacked = depth === 1 && row.length * 65 > width;
          return <div className={stacked ? styles.stacked : styles.layer} key={level}>
            {!stacked && <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
              {row.map(({ node, parents }, i) => parents.map(parent => {
                const start = position(parent, innerCount);
                const end = position(i, row.length);
                const near = level === 1 ? focus : rows[level - 2].row[parent].node;
                const connected = highlight === node.slug || highlight === near.slug;
                return <path key={node.slug + ":" + parent} data-active={highlight && connected}
                  d={`M${start} 0 C${start} 21 ${end} 19 ${end} 40`} vectorEffect="non-scaling-stroke" />;
              }))}
            </svg>}
            <div className={styles.nodes} style={stacked ? undefined : { width: rowWidth(row.length) }}>
              {row.map(({ node }) => (
                <div key={node.slug}>
                  <button type="button" aria-label={label(node) + " · " + node.title} title={node.title}
                    onMouseEnter={() => setHighlight(node.slug)} onMouseLeave={() => setHighlight(undefined)}
                    onFocus={() => setHighlight(node.slug)} onBlur={() => setHighlight(undefined)}
                    onClick={event => {
                      visit(node);
                      if (event.detail === 0) center.current?.querySelector("a")?.focus({ preventScroll: true });
                    }}>
                    <strong>{label(node)}</strong>
                    {(stacked || (row.length <= 3 && columns <= 4)) && <span>{node.title}</span>}
                  </button>
                </div>
              ))}
            </div>
          </div>;
        })}
      </div>
    );
  }

  return <>
    <div className={styles.controls}>
      <select aria-label={fr ? "Livre" : "Book"} value={focus.book}
        onChange={e => visit(nodes.find(n => n.book === Number(e.target.value))!)}>
        {[...new Set(nodes.map(n => n.book))].map(b =>
          <option value={b} key={b}>{fr ? "Livre" : "Book"} {books[b]}</option>)}
      </select>
      <div className={styles.picker}>
        <button type="button" aria-label={previous} disabled={!index} onClick={() => visit(nodes[index - 1])}><ChevronLeft size={17} /></button>
        <select aria-label="Proposition" value={index} onChange={e => visit(nodes[Number(e.target.value)])}>
          {nodes.map((p, i) => p.book === focus.book &&
            <option value={i} key={p.slug}>Proposition {p.number}</option>)}
        </select>
        <button type="button" aria-label={next} disabled={index === nodes.length - 1} onClick={() => visit(nodes[index + 1])}><ChevronRight size={17} /></button>
      </div>
      <select aria-label={fr ? "Profondeur de l’arborescence" : "Tree depth"} value={depth} onChange={e => setDepth(Number(e.target.value))}>
        <option value={1}>{fr ? "Liens directs" : "Direct links"}</option>
        <option value={2}>{fr ? "Deux niveaux" : "Two levels"}</option>
        <option value={0}>{fr ? "Tous les niveaux" : "All levels"}</option>
      </select>
      <button type="button" aria-label={back} title={back} disabled={trail.length === 1}
        onClick={() => setTrail(current => current.slice(0, -1))}><Undo2 size={17} /></button>
    </div>
    <div className={styles.legend}><span>{from}</span><span>{to}</span></div>
    <div className={styles.viewport} ref={viewport} tabIndex={0} role="region" data-expanded={depth === 0}
      aria-label={fr ? "Liens entre propositions" : "Links between propositions"}>
      <div className={styles.graph} style={{ minWidth: depth === 1 ? undefined : graphWidth }}>
        {branches(ancestors, true)}
        <div ref={center} className={styles.focus} aria-live="polite">
          <a href={"/problems/" + focus.slug}>
            <strong>{label(focus)}</strong>
            <span>{focus.title}</span>
            <ArrowUpRight size={17} aria-hidden />
          </a>
        </div>
        {branches(descendants, false)}
      </div>
    </div>
    <div className={styles.credit}>
      <span>{fr ? "Liens relevés dans les solutions de goldfinch" : "Links from goldfinch’s solutions"}</span>
      {depth !== 1 && <span>{fr ? "Chemins les plus courts" : "Shortest paths"}</span>}
    </div>
  </>;
}
