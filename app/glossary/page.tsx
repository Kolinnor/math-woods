import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { GlossaryTable } from "@/components/GlossaryTable";
import { LiveSearchForm } from "@/components/LiveSearchForm";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import {
  createGlossaryEntryAction,
  deleteGlossaryEntryAction,
  updateGlossaryEntryAction
} from "@/lib/actions/glossary-actions";
import { getCurrentUser } from "@/lib/auth";
import {
  GLOSSARY_LIMITS,
  glossaryCopy,
  glossaryInitial,
  glossaryLatexKey,
  glossaryMeaning,
  sortGlossaryEntries,
  type GlossaryEntryLike
} from "@/lib/glossary";
import { canViewGlossary, loadGlossaryEntries } from "@/lib/glossary-db";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { PROBLEM_DOMAINS, translatedDomainLabel, translatedDomainOptions } from "@/lib/domains";
import { canUseAdminTools } from "@/lib/permissions";

export const dynamic = "force-dynamic";

function foldText(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

type DomainLabels = Partial<Record<string, string>>;

function GlossaryEntryFields({
  copy,
  entry,
  domainLabels
}: {
  copy: ReturnType<typeof glossaryCopy>;
  entry?: GlossaryEntryLike;
  domainLabels: DomainLabels;
}) {
  return (
    <>
      <label className="grid gap-2">
        <span className="text-sm font-medium">{copy.latexLabel}</span>
        <input
          name="latex"
          required
          maxLength={GLOSSARY_LIMITS.latex}
          defaultValue={entry?.latex}
          placeholder={copy.latexPlaceholder}
          spellCheck={false}
          className="glossary-latex-input"
        />
      </label>
      <label className="grid gap-2">
        <span className="text-sm font-medium">{copy.domainLabel}</span>
        <select name="domainCode" required defaultValue={entry?.domainCode ?? ""}>
          <option value="" disabled>{copy.domainPlaceholder}</option>
          {translatedDomainOptions(PROBLEM_DOMAINS, domainLabels).map((domain) => (
            <optgroup key={domain.value} label={domain.label}>
              <option value={domain.value}>{domain.label}</option>
              {(domain.children ?? []).map((subdomain) => (
                <option key={subdomain.value} value={subdomain.value}>{subdomain.label}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <span className="text-sm text-[var(--muted)]">{copy.domainHelp}</span>
      </label>
      <div className="grid gap-2">
        <span className="text-sm font-medium">{copy.meaningFrLabel}</span>
        <MarkdownEditor
          name="meaningFr"
          initialValue={entry?.meaningFr ?? ""}
          placeholder={copy.meaningFrPlaceholder}
          ariaLabel={copy.meaningFrLabel}
          maxLength={GLOSSARY_LIMITS.meaning}
          minHeight="4.5rem"
          lineNumbers={false}
          localDrafts={false}
          imageUploadEnabled={false}
          linkTypes={["concept"]}
        />
      </div>
      <div className="grid gap-2">
        <span className="text-sm font-medium">{copy.meaningEnLabel}</span>
        <MarkdownEditor
          name="meaningEn"
          initialValue={entry?.meaningEn ?? ""}
          placeholder={copy.meaningEnPlaceholder}
          ariaLabel={copy.meaningEnLabel}
          maxLength={GLOSSARY_LIMITS.meaning}
          minHeight="4.5rem"
          lineNumbers={false}
          localDrafts={false}
          imageUploadEnabled={false}
          linkTypes={["concept"]}
        />
      </div>
      <p className="text-sm text-[var(--muted)]">{copy.meaningHelp}</p>
    </>
  );
}

export default async function GlossaryPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string; edit?: string; error?: string }>;
}) {
  const [user, locale, params, t] = await Promise.all([
    getCurrentUser(),
    getInterfaceLocale(),
    searchParams,
    getTranslations()
  ]);
  const domainLabels: DomainLabels = t.home.domainLabels;
  if (!canViewGlossary(user)) notFound();
  const copy = glossaryCopy(locale);
  const canEdit = Boolean(user && canUseAdminTools(user));
  const query = (params.q ?? "").trim();
  const editId = canEdit ? Number(params.edit) || null : null;
  const errorMessage =
    params.error === "duplicate"
      ? copy.duplicate
      : params.error === "meaning"
        ? copy.missingMeaning
        : params.error === "latex"
          ? copy.invalidLatex
          : params.error === "domain"
            ? copy.domainPlaceholder
            : null;

  const { entries: allEntries, unavailable } = await loadGlossaryEntries();
  const foldedQuery = foldText(query);
  const queryKey = query ? glossaryLatexKey(query) : "";
  const entries = sortGlossaryEntries(
    query
      ? allEntries.filter(
          (entry) =>
            foldText(`${entry.latex} ${entry.meaningFr} ${entry.meaningEn} ${translatedDomainLabel(entry.domainCode, domainLabels)}`).includes(foldedQuery) ||
            (queryKey !== "" && glossaryLatexKey(entry.latex).includes(queryKey))
        )
      : allEntries,
    locale
  );
  const initials = [...new Set(entries.map((entry) => glossaryInitial(glossaryMeaning(entry, locale), locale)))];

  return (
    <ForestPageLayout
      title={copy.title}
      eyebrow={copy.eyebrow}
      heroImage="/art/pine-forest.jpg"
      heroAlt="Ivan Shishkin, Pine Forest"
      description={copy.description}
      meta={<p>{copy.shown(entries.length)}</p>}
      sidebar={
        canEdit ? (
          <>
            <h2 className="mb-3 font-semibold">{copy.add}</h2>
            {errorMessage && !editId && <p className="quality-banner quality-needs-work mb-3" role="alert">{errorMessage}</p>}
            <form action={createGlossaryEntryAction} className="grid gap-3 glossary-form">
              <GlossaryEntryFields copy={copy} domainLabels={domainLabels} />
              <p className="text-sm text-[var(--muted)]">{copy.adminHelp}</p>
              <button type="submit">{copy.add}</button>
            </form>
          </>
        ) : undefined
      }
    >
      <LiveSearchForm className="glossary-search mb-5">
        <label className="grid gap-2">
          <span className="sr-only">{copy.search}</span>
          <input name="q" defaultValue={query} placeholder={copy.search} spellCheck={false} />
        </label>
      </LiveSearchForm>

      {unavailable ? (
        <p className="quality-banner quality-needs-work">{copy.unavailable}</p>
      ) : entries.length === 0 ? (
        <p className="text-[var(--muted)]">{query ? copy.empty : copy.emptyGlossary}</p>
      ) : (
        <>
          {initials.length > 1 && (
            <nav className="glossary-initials" aria-label={copy.title}>
              {initials.map((initial) => (
                <a key={initial} href={`#glossary-${initial}`}>{initial}</a>
              ))}
            </nav>
          )}
          <GlossaryTable
            entries={entries}
            locale={locale}
            groupByInitial
            rowExtras={
              canEdit
                ? (entry) =>
                    entry.id === editId ? (
                      <div className="glossary-edit">
                        {errorMessage && <p className="quality-banner quality-needs-work" role="alert">{errorMessage}</p>}
                        <form action={updateGlossaryEntryAction.bind(null, entry.id)} className="grid gap-3 glossary-form">
                          <GlossaryEntryFields copy={copy} entry={entry} domainLabels={domainLabels} />
                          <div className="flex flex-wrap gap-2">
                            <button type="submit">{copy.save}</button>
                            <Link href={`/glossary#notation-${entry.id}` as never} className="button secondary">
                              {copy.cancel}
                            </Link>
                          </div>
                        </form>
                        <form action={deleteGlossaryEntryAction.bind(null, entry.id)}>
                          <ConfirmSubmitButton className="secondary" message={copy.confirmDelete}>
                            {copy.delete}
                          </ConfirmSubmitButton>
                        </form>
                      </div>
                    ) : (
                      <div className="glossary-admin-actions">
                        <Link href={`/glossary?edit=${entry.id}#notation-${entry.id}` as never}>{copy.edit}</Link>
                      </div>
                    )
                : undefined
            }
          />
        </>
      )}
    </ForestPageLayout>
  );
}
