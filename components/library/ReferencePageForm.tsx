"use client";

import { startTransition, useActionState } from "react";
import Link from "next/link";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import { saveReferencePageAction } from "@/lib/actions/reference-page-actions";

export function ReferencePageForm({ referenceId, locale, language, pageKey, title, markdown, version, sourceVersion, draftKey, back, presentation }: {
  referenceId: number; locale: string; language: string; pageKey: string; title: string; markdown: string; presentation: boolean;
  version: number; sourceVersion?: string; draftKey: string; back: string;
}) {
  const fr = locale === "fr";
  const [state, submit, pending] = useActionState(saveReferencePageAction.bind(null, referenceId), { error: "" });
  return <form className="panel library-entry-form reference-page-form" onSubmit={event => {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => submit(data));
  }}>
    <input type="hidden" name="language" value={language} />
    <input type="hidden" name="key" value={pageKey} />
    <input type="hidden" name="version" value={version} />
    {presentation ? <input type="hidden" name="presentation" value="yes" /> : <label><span>{fr ? "Titre de la partie" : "Section title"}</span>
      <input name="title" defaultValue={title} required maxLength={CONTENT_LIMITS.title} placeholder={fr ? "Livre II" : "Book II"} />
    </label>}
    <div className="library-editor-field"><span className={presentation ? "sr-only" : undefined}>{fr ? "Présentation" : "Overview"}</span>
      <MarkdownEditor name="markdown" initialValue={markdown} ariaLabel={fr ? "Présentation" : "Overview"}
        draftKey={draftKey} confirmDraftSave required lineNumbers={false} maxLength={CONTENT_LIMITS.markdown} minHeight="18rem" />
    </div>
    {sourceVersion && <input type="hidden" name="sourceVersion" value={sourceVersion} />}
    {sourceVersion && !presentation && <>
      <label className="reference-transfer"><input type="checkbox" name="transfer" value="yes" required />
        <span>{fr ? "Déplacer cette section vers sa propre page. Le texte d’origine restera dans l’historique de la fiche."
          : "Move this section to its own page. The original text will remain in the record’s history."}</span>
      </label>
    </>}
    {state.error && <p className="quality-banner" role="alert">{state.error}</p>}
    <div className="flex flex-wrap gap-3">
      <button type="submit" disabled={pending}>{pending ? (fr ? "Enregistrement…" : "Saving…") : fr ? "Enregistrer" : "Save"}</button>
      <Link href={back as never} className="button secondary">{fr ? "Annuler" : "Cancel"}</Link>
    </div>
  </form>;
}
