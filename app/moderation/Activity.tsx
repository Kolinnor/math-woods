import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { loadActivity, type ActivityCounts } from "@/lib/moderation-activity";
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

export async function Activity({ week = 0, compact = false }: { week?: number; compact?: boolean }) {
  const fr = (await getInterfaceLocale()) === "fr";
  const locale = fr ? "fr-FR" : "en-GB";
  const t = fr ? labels.fr : labels.en;
  const format = (n: number | null) => n === null ? "—" : n.toLocaleString(locale);
  // Keep the moderation queues available if analytics fail.
  const activity = await loadActivity(week).catch(() => null);
  if (!activity) return <p className="panel mb-4 p-3" role="status">
    {fr ? "Le bilan est temporairement indisponible." : "Activity is temporarily unavailable."}
  </p>;
  const { days, total } = activity;
  const today = fr ? "Aujourd’hui" : "Today";
  const yesterday = fr ? "Hier" : "Yesterday";
  const date = (key: string, short = false) => new Date(key + "T12:00:00Z").toLocaleDateString(locale, {
    timeZone: "UTC", day: "numeric", month: short ? "2-digit" : "short"
  });
  const weekLabel = date(days[6].day) + " – " + date(days[0].day);
  const peak = Math.max(1, ...days.map(day => day.views ?? 0));
  const views = days.every(day => day.views !== null) ? days.reduce((sum, day) => sum + (day.views ?? 0), 0) : null;

  if (compact) return (
    <dl className={styles.cards}>
      {highlights.map(key => <div key={key}>
        <dt>{t[key]}</dt>
        <dd>{format(days[0][key])} <small>{yesterday} · {format(days[1][key])}</small></dd>
      </div>)}
    </dl>
  );

  const previous = fr ? "7 jours précédents" : "Previous 7 days";
  const next = fr ? "7 jours suivants" : "Next 7 days";
  const link = (n: number) => (`/moderation/performance?week=${n}` as never);
  const caption = fr ? "Activité quotidienne" : "Daily activity";
  return (
    <section className={styles.activity}>
      <nav className={styles.heading} aria-label={fr ? "Période" : "Period"}>
        {week < 3 ? <Link className={styles.link} href={link(week + 1)} aria-label={previous}>
          <ChevronLeft size={18} aria-hidden /><span>{previous}</span>
        </Link> : <span />}
        <h2>{weekLabel}</h2>
        {week > 0 ? <Link className={styles.link} href={link(week - 1)} aria-label={next}>
          <span>{next}</span><ChevronRight size={18} aria-hidden />
        </Link> : <span />}
      </nav>
      <div className={styles.subhead}>
        <span>{fr ? "Heure de Paris" : "Paris time"}{week === 0 && (fr ? " · Journée en cours" : " · Today is incomplete")}</span>
        {week > 1 && <Link href={link(0)}>{fr ? "Revenir à aujourd’hui" : "Back to today"}</Link>}
      </div>

      <section className={styles.traffic}>
        <div className={styles.heading}>
          <h3>{t.views}</h3>
          {views !== null && <strong>{format(views)} {fr ? "sur 7 jours" : "in 7 days"}</strong>}
        </div>
        {days.some(day => day.views !== null) ?
          <ol className={styles.bars}>
            {[...days].reverse().map((day, i) => <li key={day.day} data-today={week === 0 && i === 6}>
              <b>{format(day.views)}</b>
              <div><i style={{ height: ((day.views ?? 0) / peak * 100) + "%" }} /></div>
              <time dateTime={day.day}>{date(day.day, true)}</time>
            </li>)}
          </ol>
          : <p>{fr ? "Mesure du trafic indisponible sur cette période." : "Traffic measurements are unavailable for this period."}</p>}
        <p>{fr
          ? "Estimation à partir des premiers affichages signalés par les navigateurs. Certaines navigations internes ne sont pas comptées. Un tiret indique une mesure absente ou incomplète."
          : "Estimated page loads from browsers reporting first contentful paint. Some in-app navigations are missed. A dash means measurements are missing or incomplete."}</p>
      </section>

      <p className={styles.hint}>{fr ? "Faites défiler le tableau pour voir les autres jours et le total." : "Scroll across for more days and the total."}</p>
      <div className={styles.scroll} role="region" aria-label={caption} tabIndex={0}>
        <table className={styles.table}>
          <thead><tr>
            <th scope="col">{caption}</th>
            {days.map((day, i) => <th scope="col" key={day.day}>
              <time dateTime={day.day}>{!week && i === 0 ? today : !week && i === 1 ? yesterday : date(day.day)}</time>
            </th>)}
            <th scope="col">{fr ? "7 jours" : "7 days"}</th>
          </tr></thead>
          <tbody>{metrics.map(key =>
            <tr key={key} data-metric={key} data-detail={["distinctProblems", "solvers", "problemLikes", "solutionLikes"].includes(key)}>
              <th scope="row">{t[key]}</th>
              {days.map(day => <td key={day.day}>{format(day[key])}</td>)}
              <td>{format(total[key])}</td>
            </tr>
          )}</tbody>
        </table>
      </div>
      <details className={styles.notes}>
        <summary>{fr ? "Comment sont comptés les chiffres ?" : "How are these figures counted?"}</summary>
        {fr ? <>
          <p>Les créations sont datées de leur premier enregistrement. Les traductions comptent une seule fois. Seuls les problèmes publiés et répertoriés, leurs solutions et leurs indications sont retenus.</p>
          <p>Une résolution correspond à un membre qui a marqué un problème comme résolu. Sur sept jours, chaque membre et chaque problème distinct ne comptent qu’une fois dans leurs lignes respectives.</p>
          <p>Les J’aime datés concernent les problèmes, solutions, discussions et annonces. Les favoris automatiques des auteurs sont exclus. Les J’aime du forum et des explorations ne sont pas datés.</p>
          <p>Les messages regroupent les discussions, le forum et les commentaires, sans la messagerie privée. Les signalements incluent ceux du forum. Les retraits et suppressions peuvent modifier les chiffres passés.</p>
        </> : <>
          <p>Creations use their first recorded date. Translations count once. Only published, listed problems and their solutions and hints are included.</p>
          <p>A solve is one member marking one problem as solved. The seven-day counts for distinct problems and members count each only once.</p>
          <p>Dated likes include problems, solutions, discussions and announcements. Automatic author favorites are excluded. Forum and exploration likes have no date.</p>
          <p>Posts include discussions, the forum and comments, never private messages. Reports include forum reports. Removals and deletions can change past figures.</p>
        </>}
      </details>
    </section>
  );
}
