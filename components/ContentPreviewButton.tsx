"use client";

import { submittedConceptProofs } from "@/lib/concept-proofs";
import { ConceptProofsSection, type RenderedConceptProof } from "@/components/ConceptProofsSection";
import { ContentHistorySection } from "@/components/ContentHistorySection";
import { additionalLinksCopy, type AdditionalConceptLink } from "@/lib/additional-concept-links";
import { Eye, Loader2, X } from "lucide-react";
import { useRef, useState } from "react";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { MarkdownInline } from "@/components/MarkdownInline";
import { ProblemCitations } from "@/components/ProblemCitations";
import type { ProblemCitation } from "@/lib/problem-citations";
import { dictionaryForLocale } from "@/lib/i18n/dictionary";
import type { InterfaceLocale } from "@/lib/i18n/types";

type ContentPreviewButtonProps = {
  contentType: "concept" | "problem" | "solution";
  locale?: InterfaceLocale;
};

type PreviewResponse = {
  additionalLinks?: (AdditionalConceptLink & { notationHtml?: string })[];
  isOriginal?: boolean;
  citations?: ProblemCitation[];
  titleHtml?: string;
  bodyHtml?: string;
  historyHtml?: string;
  proofs?: RenderedConceptProof[];
  historySpoiler?: boolean;
  error?: string;
};

export function ContentPreviewButton({ contentType, locale = "en" }: ContentPreviewButtonProps) {
  const t = dictionaryForLocale(locale);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);

  async function openPreview() {
    const form = buttonRef.current?.closest("form");
    if (!form) return;

    const formData = new FormData(form);
    const title = String(formData.get("title") ?? "").trim();
    const bodyMarkdown = String(formData.get("bodyMarkdown") ?? "");

    setPreview(null);
    setLoading(true);
    dialogRef.current?.showModal();

    try {
      const response = await fetch("/api/content-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, bodyMarkdown, proofs: contentType === "concept" ? submittedConceptProofs(formData) : [], language: formData.get("language"), additionalConceptSlugs: JSON.parse(String(formData.get("additionalConceptSlugs") ?? "[]")), additionalConceptNotations: JSON.parse(String(formData.get("additionalConceptNotations") ?? "{}")), historyMarkdown: formData.get("historyMarkdown") ?? "", historyEnabled: formData.get("historyEnabled") === "on", historySpoiler: contentType === "problem" && formData.get("historySpoiler") === "on", isOriginal: contentType === "problem" && formData.get("isOriginal") === "true", citations: JSON.parse(String(formData.get(contentType === "concept" ? "conceptCitations" : "problemCitations") ?? "[]")) })
      });
      const result = await response.json() as PreviewResponse;
      if (!response.ok) throw new Error(result.error || t.contentEditor.previewFailed);
      setPreview(result);
    } catch (error) {
      setPreview({ error: error instanceof Error ? error.message : t.contentEditor.previewFailed });
    } finally {
      setLoading(false);
    }
  }

  // Solutions are written in a form with no title field, so the preview sheet shows
  // the body alone rather than inventing a heading for it.
  const hasTitleField = contentType !== "solution";
  const fallbackTitle = contentType === "problem" ? t.contentEditor.untitledProblem : t.contentEditor.untitledConcept;
  const typeLabel =
    contentType === "problem"
      ? t.searchPage.problems
      : contentType === "concept"
        ? t.searchPage.concepts
        : t.problemDetail.solution;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="secondary content-preview-button"
        onClick={openPreview}
        aria-haspopup="dialog"
      >
        <Eye size={17} aria-hidden="true" />
        {t.contentEditor.preview}
      </button>
      <dialog
        ref={dialogRef}
        className="content-preview-dialog"
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="content-preview-dialog-header">
          <span>{t.contentEditor.preview}</span>
          <button
            type="button"
            className="secondary icon-button"
            aria-label={t.contentEditor.closePreview}
            title={t.contentEditor.closePreview}
            onClick={() => dialogRef.current?.close()}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="content-preview-dialog-body">
          {loading && (
            <div className="content-preview-loading" role="status">
              <Loader2 size={20} className="spin" aria-hidden="true" />
              {t.contentEditor.renderingPreview}
            </div>
          )}
          {!loading && preview?.error && (
            <p className="quality-banner quality-needs-work" role="alert">{preview.error}</p>
          )}
          {!loading && preview?.titleHtml !== undefined && preview.bodyHtml !== undefined && (
            <article className={`content-preview-sheet content-preview-${contentType}`}>
              <p className="content-preview-type">{typeLabel}</p>
              {hasTitleField && (
                <h1>
                  <MarkdownInline html={preview.titleHtml || fallbackTitle} />
                </h1>
              )}
              <div className="content-preview-markdown">
                <MarkdownBlock html={preview.bodyHtml} />
              </div>
              <ConceptProofsSection proofs={preview.proofs ?? []} locale={locale} />
              {preview.historyHtml && <ContentHistorySection html={preview.historyHtml} spoiler={preview.historySpoiler} locale={locale} />}
              {Boolean(preview.additionalLinks?.length) && <section className="additional-concept-links"><h2>{additionalLinksCopy(locale).title}</h2>
                <ul>{preview.additionalLinks!.map(link => <li key={link.slug}><a href={`/concepts/${link.slug}`} target="_blank" rel="noreferrer">{link.notationHtml && <><MarkdownInline className="linked-concept-notation" html={link.notationHtml} />{" : "}</>}{link.title}</a></li>)}</ul>
              </section>}
              <ProblemCitations citations={preview.citations ?? []} isOriginal={preview.isOriginal} locale={locale} />
            </article>
          )}
        </div>
      </dialog>
    </>
  );
}
