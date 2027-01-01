"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type PointerEvent } from "react";
import { addDaysToDateKey } from "@/lib/daily-problem-schedule";
import styles from "./activity.module.css";

type Point = { day: string; views: number | null };
type Props = {
  points: Point[];
  earliest: string;
  today: string;
  firstTraffic: string | null;
  fr: boolean;
};

const base = "/moderation/performance";
const url = (from: string, to: string) => `${base}?from=${from}&to=${to}` as never;

export function TrafficHistory({ points, earliest, today, firstTraffic, fr }: Props) {
  const router = useRouter();
  const from = points[0].day;
  const to = points[points.length - 1].day;
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const locale = fr ? "fr-FR" : "en-GB";
  const date = (key: string, full = false) => new Date(key + "T12:00:00Z").toLocaleDateString(locale, {
    timeZone: "UTC", day: "numeric", month: full ? "short" : "2-digit", year: full ? "numeric" : undefined
  });
  const fmt = (n: number | null) => n === null ? "—" : n.toLocaleString(locale);
  const peak = Math.max(1, ...points.map(day => day.views ?? 0));
  const measured = points.filter(p => p.views !== null);
  const sum = measured.reduce((n, p) => n + p.views!, 0);
  const dense = points.length > 7;
  const lower = Math.min(anchor ?? -1, hover ?? -1);
  const upper = Math.max(anchor ?? -1, hover ?? -1);
  const at = (e: PointerEvent<HTMLOListElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - rect.left) / rect.width * points.length);
    return Math.max(0, Math.min(points.length - 1, i));
  };
  const cancel = () => { setAnchor(null); setHover(null); };

  return (
    <>
      <div className={styles.filters}>
        <div className={styles.shortcuts}>
          {[7, 30, 90].map(n => {
            const first = addDaysToDateKey(today, 1 - n);
            return first < earliest ? null : <Link key={n} scroll={false} prefetch={false}
              aria-current={first === from && to === today ? "page" : undefined} href={n === 7 ? (base as never) : url(first, today)}>
              {n} {fr ? "jours" : "days"}
            </Link>;
          })}
          <Link href={`${base}?period=all` as never} scroll={false} prefetch={false}
            aria-current={from === earliest && to === today ? "page" : undefined}>
            {fr ? "Depuis le début" : "All time"}
          </Link>
        </div>
        <form className={styles.dates} action={base} onSubmit={event => {
          event.preventDefault();
          if (start && end && start <= end) router.push(url(start, end), { scroll: false });
        }}>
          <label>{fr ? "Du" : "From"}
            <input name="from" type="date" required min={earliest} max={today} value={start}
              onChange={event => setStart(event.target.value)} />
          </label>
          <label>{fr ? "Au" : "To"}
            <input name="to" type="date" required min={start || earliest} max={today} value={end}
              onChange={event => setEnd(event.target.value)} />
          </label>
          <button type="submit">{fr ? "Afficher" : "Show"}</button>
        </form>
      </div>
      <section className={styles.traffic}>
        <div className={styles.heading}>
          <h3>{fr ? "Chargements de pages" : "Page loads"}</h3>
          {measured.length > 0 && <strong>
            {fmt(sum)} · {measured.length}/{points.length} {fr ? "jours mesurés" : "days measured"}
          </strong>}
        </div>
        {measured.length > 0 ? <>
          <div className={styles.readout}>
            {anchor !== null && lower >= 0 && lower !== upper
              ? date(points[lower].day, true) + " – " + date(points[upper].day, true)
              : hover !== null ? date(points[hover].day, true) + " · " + fmt(points[hover].views)
              : points.length === 1 ? date(from, true) : fr ? "Fais glisser sur le graphique pour zoomer." : "Drag across the chart to zoom in."}
          </div>
          <ol className={styles.bars} data-dense={dense} aria-label={fr ? "Trafic par jour" : "Daily traffic"}
            style={{gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))`}}
            onPointerDown={e => {
              if (e.button !== 0 || !e.isPrimary || points.length < 2) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setAnchor(at(e));
              setHover(at(e));
            }}
            onPointerMove={e => { if (e.isPrimary) setHover(at(e)); }}
            onPointerLeave={() => { if (anchor === null) setHover(null); }}
            onPointerCancel={cancel}
            onPointerUp={e => {
              if (anchor === null || !e.isPrimary) return;
              const i = at(e);
              const a = points[Math.min(i, anchor)].day;
              const b = points[Math.max(i, anchor)].day;
              cancel();
              if (a !== from || b !== to) router.push(url(a, b), { scroll: false });
            }}>
            {points.map(({day,views}, i) => <li key={day} data-today={day === today} data-missing={views === null}
              data-selected={hover === i || (anchor !== null && i >= lower && i <= upper)}
              aria-label={date(day, true) + " · " + fmt(views)}>
              {!dense && <b>{fmt(views)}</b>}
              <div><i style={{ height: ((views ?? 0) / peak * 100) + "%" }} /></div>
              {!dense && <time dateTime={day}>{date(day)}</time>}
            </li>)}
          </ol>
          {dense && <div className={styles.axis}><span>{date(from,true)}</span><span>{date(to,true)}</span></div>}
        </> : <p>{fr ? "Aucune mesure de trafic disponible sur cette période." : "No traffic measurements for this period."}</p>}
        {firstTraffic && from < firstTraffic && <p>
          {fr ? "Première mesure conservée le " : "First archived measurement on "}
          {date(firstTraffic, true)}.{" "}
          <Link scroll={false} prefetch={false} href={url(firstTraffic, today)}>
            {fr ? "Voir tout le trafic disponible" : "Show all available traffic"}
          </Link>
        </p>}
        <p>{fr
          ? "Estimation des premiers affichages signalés par les navigateurs. Certaines navigations internes échappent à la mesure. Les zones grisées correspondent aux jours sans données fiables."
          : "Estimated page loads from browsers reporting first contentful paint. Some in-app navigations are missed. Shaded areas indicate missing or incomplete measurements."}</p>
      </section>
    </>
  );
}
