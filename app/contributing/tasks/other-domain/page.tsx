import type { Route } from "next";
import Link from "next/link";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { OTHER_DOMAIN_SORTING_HREF, otherDomainContributions } from "@/lib/other-domain";

export const dynamic = "force-dynamic";

const COPY = {
  fr: {
    eyebrow: "Contribuer",
    title: "Vos contributions classées « Autre »",
    intro:
      "Aucun problème ni concept ne devrait rester dans le domaine « Autre ». Cliquez sur chacun pour lui choisir un ou plusieurs vrais domaines. Si vous ne savez pas lequel choisir, les utilisateurs de confiance s’en occuperont.",
    empty: "Aucune de vos contributions n’est classée « Autre ». Merci !",
    problems: "Problèmes",
    concepts: "Concepts",
    allProblems: "Tous les problèmes classés « Autre »",
    allConcepts: "Tous les concepts classés « Autre »"
  },
  en: {
    eyebrow: "Contribute",
    title: "Your contributions classified as “Other”",
    intro:
      "No problem or concept should stay in the “Other” domain. Open each one to choose one or more real domains. If you do not know which one to choose, trusted users will take care of it.",
    empty: "None of your contributions is classified as “Other”. Thank you!",
    problems: "Problems",
    concepts: "Concepts",
    allProblems: "All problems classified as “Other”",
    allConcepts: "All concepts classified as “Other”"
  }
};

export default async function OtherDomainSortingPage() {
  const [user, locale] = await Promise.all([requireUser(OTHER_DOMAIN_SORTING_HREF), getInterfaceLocale()]);
  const t = locale === "fr" ? COPY.fr : COPY.en;
  const { problems, concepts } = await otherDomainContributions(prisma, user.id);

  const list = (heading: string, kind: "problems" | "concepts", items: { id: number; slug: string; title: string; language: string }[]) =>
    items.length > 0 && (
      <div>
        <h2>{heading} <span className="muted">({items.length})</span></h2>
        <ul className="contribution-task-list">
          {items.map((item) => (
            <li key={item.id}>
              <Link href={`/${kind}/${item.slug}/edit` as Route}>
                <strong>{item.title}</strong>
                <span className="muted">{item.language.toUpperCase()}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <ForestPageLayout title={t.title} eyebrow={t.eyebrow} heroImage="/art/oak-grove.jpg" heroAlt="Ivan Shishkin, Oak Grove">
      <div className="contribution-task-list-page grid gap-4">
        <p>{t.intro}</p>
        {problems.length + concepts.length === 0 && <p className="success-text">{t.empty}</p>}
        {list(t.problems, "problems", problems)}
        {list(t.concepts, "concepts", concepts)}
        <p className="muted">
          <Link href={"/contributing/tasks/list?task=problems-other-domain" as Route}>{t.allProblems}</Link>
          {" · "}
          <Link href={"/contributing/tasks/list?task=concepts-other-domain" as Route}>{t.allConcepts}</Link>
        </p>
      </div>
    </ForestPageLayout>
  );
}
