import type { Route } from "next";
import Link from "next/link";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { ProblemDomainPicker } from "@/components/ProblemDomainPicker";
import { LibraryPagination } from "@/components/library/LibraryPagination";
import { getCurrentUser } from "@/lib/auth";
import { conceptsToClassifyPage } from "@/lib/concept-classification";
import { classificationCopy } from "@/lib/concept-classification-copy";
import { MAX_CONCEPT_DOMAINS } from "@/lib/concept-domains";
import { contributionPreviewHtml } from "@/lib/contribution-preview";
import { prisma } from "@/lib/db";
import { PROBLEM_DOMAINS, translatedDomainOptions } from "@/lib/domains";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { contentLanguageLabel } from "@/lib/languages";
import { canUseModerationTools } from "@/lib/permissions";
import { getPreferredContentLanguage } from "@/lib/server-language";
import { contentLanguageViewHref } from "@/lib/translation-routing";
import { QuickClassification } from "./QuickClassification";

export const dynamic = "force-dynamic";

export default async function ClassifyConceptsPage({ searchParams }: {
  searchParams: Promise<{ page?: string }>;
}) {
  const [params, language, locale, t, user] = await Promise.all([
    searchParams, getPreferredContentLanguage(), getInterfaceLocale(), getTranslations(), getCurrentUser()
  ]);
  const { count, page, totalPages, items } = await conceptsToClassifyPage(prisma, language, Number(params.page));
  const title = classificationCopy(locale).title;
  const picker = user && canUseModerationTools(user) ? (
    <ProblemDomainPicker
      domains={translatedDomainOptions(PROBLEM_DOMAINS.filter(domain => domain.value !== "other"), t.home.domainLabels)}
      labels={t.problems.domainPicker} locale={locale} maxDomains={MAX_CONCEPT_DOMAINS}
      initialValues={[]} allowEmpty initiallyExpanded showPrimaryDomain showSubdomains showSpoilerToggle={false}
    />
  ) : null;

  return (
    <ForestPageLayout className="contribution-tasks-page" title={title}
      heroImage="/art/oak-grove.jpg" heroAlt="Ivan Shishkin, Oak Grove"
      meta={<p>{t.contributionTasks.remaining(count)} · {t.concepts.sortMostLinked}</p>}
      actions={<Link href="/contributing/tasks" className="button secondary">{t.contributionTasks.listBack}</Link>}
    >
      {items.length === 0 ? <p className="success-text">{t.contributionTasks.listEmpty}</p> : (
        <ul className="classify-list">
          {items.map(item => (
            <li key={item.id}>
              <div className="classify-summary">
                <Link prefetch={false} href={contentLanguageViewHref("/concepts", item.slug, item.language) as Route}>
                  <AsyncMarkdownInline markdown={item.title} />
                </Link>
                <span className="content-language-badge" title={contentLanguageLabel(item.language)}>{item.language.toUpperCase()}</span>
                <span className="muted text-xs">{t.concepts.incomingLinks(item.incoming)}</span>
              </div>
              {picker && <QuickClassification id={item.id} version={item.updatedAt.getTime()} locale={locale}
                rateLimit={t.contentEditor.creationRateLimitHeading}>{picker}</QuickClassification>}
              <div className="contribution-task-excerpt prose-math" aria-hidden="true" inert
                dangerouslySetInnerHTML={{ __html: contributionPreviewHtml(item.bodyHtml) }} />
            </li>
          ))}
        </ul>
      )}
      <LibraryPagination pathname="/contributing/tasks/classify" query={{}} page={page}
        totalPages={totalPages} locale={locale} label={title} />
    </ForestPageLayout>
  );
}
