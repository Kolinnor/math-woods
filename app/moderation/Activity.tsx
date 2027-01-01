import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { addDaysToDateKey } from "@/lib/daily-problem-schedule";
import { TrafficHistory } from "./TrafficHistory";
import { loadActivity, type ActivityCounts, type ActivitySelection } from "@/lib/moderation-activity";
import styles from "./activity.module.css";

const labels = {
  fr: {
    views: "Chargements de pages", accounts: "Inscriptions", problems: "Nouveaux problèmes",
    concepts: "Nouveaux concepts", solutions: "Solutions ajoutées", hints: "Indications ajoutées",
    solves: "Résolutions", distinctProblems: "Problèmes distincts résolus", solvers: "Membres ayant résolu",
    likes: "J’aime", problemLikes: "dont sur les problèmes", solutionLikes: "dont sur les solutions",
    messages: "Messages et commentaires", reports: "Signalements reçus"
  },
  en: {
    views: "Page loads", accounts: "Sign-ups", problems: "New problems",
    concepts: "New concepts", solutions: "Solutions added", hints: "Hints added",
    solves: "Solves", distinctProblems: "Distinct problems solved", solvers: "Members who solved a problem",
    likes: "Likes", problemLikes: "on problems", solutionLikes: "on solutions",
    messages: "Posts and comments", reports: "Reports received"
  }
};
const metrics: (keyof ActivityCounts)[] = [
  "accounts", "problems", "concepts", "solutions", "hints", "solves", "distinctProblems", "solvers",
  "likes", "problemLikes", "solutionLikes", "messages", "reports"
];
const highlights = ["views", "problems", "solves", "likes"] as const;

export async function Activity({ compact = false, ...selection }: ActivitySelection & { compact?: boolean }) {
  const fr = (await getInterfaceLocale()) === "fr";
  const locale = fr ? "fr-FR" : "en-GB";
  const t = fr ? labels.fr : labels.en;
  const format = (n: number | null) => n === null ? "—" : n.toLocaleString(locale);
  // Keep the moderation queues available if analytics fail.
  const activity = await loadActivity(selection).catch(() => null);
  if (!activity) return <p className="panel mb-4 p-3" role="status">
    {fr ? "Le bilan est temporairement indisponible." : "Activity is temporarily unavailable."}
  </p>;
  const { days, total, earliest, firstTraffic, today: todayKey, from, to } = activity;
  const today = fr ? "Aujourd’hui" : "Today";
  const yesterday = fr ? "Hier" : "Yesterday";
  const date = (key: string) => new Date(key + "T12:00:00Z").toLocaleDateString(locale, {
    timeZone: "UTC", day: "numeric", month: "short", year: key.slice(0, 4) === todayKey.slice(0, 4) ? undefined : "2-digit"
  });
  if (compact) return (
    <dl className={styles.cards}>
      {highlights.map(key => <div key={key}>
        <dt>{t[key]}</dt>
        <dd>{format(days[0][key])} <small>{yesterday} · {format(days[1][key])}</small></dd>
      </div>)}
    </dl>
  );

  const custom = Boolean(selection.from || selection.to || selection.period);
  const week = to === todayKey ? 0 : selection.week ?? 0;
  const offset = typeof selection.offset === "string" && /^\d{1,5}$/.test(selection.offset)
    ? Math.min(Math.floor((days.length - 1) / 7), Math.floor(Number(selection.offset) / 7)) * 7 : 0;
  const visible = days.slice(offset, offset + 7);
  const tablePage = (n: number) => (`/moderation/performance?from=${from}&to=${to}&offset=${n}` as never);
  const prev = offset + 7 < days.length ? tablePage(offset + 7)
    : !custom && from > earliest ? (`/moderation/performance?week=${week + 1}` as never) : null;
  const next = offset > 0 ? tablePage(offset - 7)
    : !custom && to < todayKey ? (`/moderation/performance?week=${week - 1}` as never) : null;
  const previous = fr ? "Jours précédents" : "Earlier days";
  const following = fr ? "Jours suivants" : "Later days";
  const caption = fr ? "Activité quotidienne" : "Daily activity";
  const fullPeriod = days.length > 7;
  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  const label = (day: string) => day === todayKey ? today : day === yesterdayKey ? yesterday : date(day);
  return (
    <section className={styles.activity}>
      <TrafficHistory key={from + to} earliest={earliest} firstTraffic={firstTraffic} today={todayKey} fr={fr}
        points={days.map(({day, views}) => ({day, views})).reverse()} />
      <nav className={styles.heading} aria-label={fr ? "Jours affichés" : "Displayed dates"}>
        {prev ? <Link className={styles.link} href={prev} prefetch={false} scroll={false} aria-label={previous}>
          <ChevronLeft size={18} aria-hidden /><span>{previous}</span>
        </Link> : <span />}
        <h2>{date(visible[visible.length - 1].day)}{visible.length > 1 && " – " + date(visible[0].day)}</h2>
        {next ? <Link className={styles.link} href={next} prefetch={false} scroll={false} aria-label={following}>
          <span>{following}</span><ChevronRight size={18} aria-hidden />
        </Link> : <span />}
      </nav>
      <div className={styles.subhead}>
        {fr ? "Heure de Paris" : "Paris time"}{to === todayKey && (fr ? " · Journée en cours" : " · Today is incomplete")}
        {fullPeriod && <span>{fr ? "Total sur " : "Total for "}{days.length}{fr ? " jours" : " days"}</span>}
      </div>
      <p className={styles.hint}>{fr ? "Faites défiler le tableau pour voir les autres jours et le total." : "Scroll across for more days and the total."}</p>
      <div className={styles.scroll} role="region" aria-label={caption} tabIndex={0}>
        <table className={styles.table}>
          <thead><tr>
            <th scope="col">{caption}</th>
            {visible.map(day => <th scope="col" key={day.day}>
              <time dateTime={day.day}>{label(day.day)}</time>
            </th>)}
            <th scope="col">Total</th>
          </tr></thead>
          <tbody>
            <tr data-metric="views">
              <th scope="row">{t.views}</th>
              {visible.map(day => <td key={day.day}>{format(day.views)}</td>)}
              <td>{days.every(day => day.views !== null) ? format(days.reduce((n, d) => n + (d.views ?? 0), 0)) : "—"}</td>
            </tr>
            {metrics.map(key =>
              <tr key={key} data-metric={key} data-detail={["distinctProblems", "solvers", "problemLikes", "solutionLikes"].includes(key)}>
                <th scope="row">{t[key]}</th>
                {visible.map(day => <td key={day.day}>{format(day[key])}</td>)}
                <td>{format(total[key])}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <details className={styles.notes}>
        <summary>{fr ? "Comment sont comptés les chiffres ?" : "How are these figures counted?"}</summary>
        {fr ? <>
          <p>Les créations sont datées de leur premier enregistrement. Les traductions comptent une seule fois. Seuls les problèmes publiés et répertoriés, leurs solutions et leurs indications sont retenus.</p>
          <p>Une résolution correspond à un membre qui a marqué un problème comme résolu. Sur la période sélectionnée, chaque membre et chaque problème distinct ne comptent qu’une fois dans leurs lignes respectives.</p>
          <p>Les J’aime datés concernent les problèmes, solutions, discussions et annonces. Les favoris automatiques des auteurs sont exclus. Les J’aime du forum et des explorations ne sont pas datés.</p>
          <p>Les messages regroupent les discussions, le forum et les commentaires, sans la messagerie privée. Les signalements incluent ceux du forum. Les retraits et suppressions peuvent modifier les chiffres passés.</p>
        </> : <>
          <p>Creations use their first recorded date. Translations count once. Only published, listed problems and their solutions and hints are included.</p>
          <p>A solve is one member marking one problem as solved. The period counts for distinct problems and members count each only once.</p>
          <p>Dated likes include problems, solutions, discussions and announcements. Automatic author favorites are excluded. Forum and exploration likes have no date.</p>
          <p>Posts include discussions, the forum and comments, never private messages. Reports include forum reports. Removals and deletions can change past figures.</p>
        </>}
      </details>
    </section>
  );
}
