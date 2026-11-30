"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LazyMarkdownEditor } from "@/components/markdown/LazyMarkdownEditor";
import { browserUUID } from "@/lib/browser-uuid";
import type { ForumActionState } from "@/lib/actions/forum-actions";
import { FORUM_BODY_LIMIT, FORUM_CATEGORIES, FORUM_TITLE_LIMIT } from "@/lib/forum-policy";
import { forumCopy } from "@/lib/forum-copy";

type Draft = { title: string; bodyMarkdown: string; category: string; language: string };
export function ForumComposer({ action, locale, userId, draftId, topicFields = false, initial, version, parentId, expanded = true, submitLabel }: {
  action: (state: ForumActionState, data: FormData) => Promise<ForumActionState>;
  locale: "fr" | "en"; userId: number; draftId: string; topicFields?: boolean;
  initial?: Partial<Draft>; version?: number; parentId?: number; expanded?: boolean; submitLabel: string;
}) {
  const copy = forumCopy[locale];
  const router = useRouter();
  const [state, submit, pending] = useActionState(action, { error: "" });
  const [open, setOpen] = useState(expanded);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<Draft>({ title: initial?.title ?? "", bodyMarkdown: initial?.bodyMarkdown ?? "", category: initial?.category ?? "MATH", language: initial?.language ?? locale });
  const [editorValue, setEditorValue] = useState(draft.bodyMarkdown);
  const [editorRevision, setEditorRevision] = useState(0);
  const [conflictingDraft, setConflictingDraft] = useState<Draft | null>(null);
  const key = `mw-forum-draft:${userId}:${draftId}`;
  const token = useRef("");
  const submitted = useRef("");
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    token.current = browserUUID();
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      // A new server revision must not silently be overwritten with an old edit draft.
      if (saved && ["title", "bodyMarkdown", "category", "language"].every(field => typeof saved.draft?.[field] === "string") && saved.version === version) {
        setDraft(current => ({ ...current, ...saved.draft }));
        setEditorValue(saved.draft.bodyMarkdown);
      } else if (saved && ["title", "bodyMarkdown", "category", "language"].every(field => typeof saved.draft?.[field] === "string")) {
        setConflictingDraft(saved.draft);
      }
    } catch { /* Storage is optional. */ }
    setReady(true);
  }, [key, version]);
  useEffect(() => {
    if (!ready || conflictingDraft || state.saved) return;
    const timer = setTimeout(() => {
      try { localStorage.setItem(key, JSON.stringify({ version, draft })); } catch { /* Keep editing when storage is unavailable. */ }
    }, 250);
    return () => clearTimeout(timer);
  }, [draft, key, ready, version, conflictingDraft, state.saved]);
  useEffect(() => {
    if (state.error) errorRef.current?.focus();
    if (!state.saved || !state.href) return;
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (JSON.stringify(saved?.draft) === submitted.current) localStorage.removeItem(key);
    } catch { /* Preserve drafts if they cannot be checked. */ }
    router.push(state.href as never);
    setOpen(false);
    setReady(false);
  }, [state, router, key]);
  if (!open) return <button type="button" onClick={() => setOpen(true)}>{copy.writeReply}</button>;
  return <form className="forum-composer" aria-busy={pending} onSubmit={event => {
    event.preventDefault();
    if (pending || !ready) return;
    const data = new FormData(event.currentTarget);
    data.set("submissionKey", token.current);
    submitted.current = JSON.stringify(draft);
    startTransition(() => submit(data));
  }}>
    {state.error && <p className="quality-banner" ref={errorRef} tabIndex={-1} role="alert">{state.error}</p>}
    {conflictingDraft && <div className="quality-banner" role="status">
      <p>{locale === "fr" ? "Le message a changé depuis votre brouillon. La version actuelle est affichée ; votre brouillon est conservé." : "The message has changed since your draft. The current version is shown; your draft has been kept."}</p>
      <button type="button" className="secondary" onClick={() => { setDraft(conflictingDraft); setEditorValue(conflictingDraft.bodyMarkdown); setEditorRevision(n => n + 1); setConflictingDraft(null); }}>{locale === "fr" ? "Restaurer mon brouillon" : "Restore my draft"}</button>
      <button type="button" className="secondary" onClick={() => setConflictingDraft(null)}>{locale === "fr" ? "Garder la version actuelle" : "Keep the current version"}</button>
    </div>}
    <fieldset disabled={pending} className="contents">
      {topicFields && <>
        <label>{copy.title}<input name="title" required maxLength={FORUM_TITLE_LIMIT} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} />
          <small className="muted">{draft.title.length}/{FORUM_TITLE_LIMIT}</small></label>
        <div className="forum-field-row">
          <label>{copy.category}<select name="category" value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })}>
            {FORUM_CATEGORIES.map(category => <option key={category} value={category}>{copy.categories[category]}</option>)}
          </select></label>
          <label>{copy.language}<select name="language" value={draft.language} onChange={e => setDraft({ ...draft, language: e.target.value })}><option value="fr">Français</option><option value="en">English</option></select></label>
        </div>
      </>}
      {version && <input type="hidden" name="version" value={version} />}
      {parentId && <input type="hidden" name="parentId" value={parentId} />}
      {ready && <LazyMarkdownEditor key={editorRevision} name="bodyMarkdown" ariaLabel={copy.message} required maxLength={FORUM_BODY_LIMIT} localDrafts={false} imageUploadEnabled={false}
        initialValue={editorValue} onValueChange={bodyMarkdown => setDraft(current => ({ ...current, bodyMarkdown }))} minHeight="220px" />}
      <small className={draft.bodyMarkdown.length > FORUM_BODY_LIMIT ? "forum-error" : "muted"}>{draft.bodyMarkdown.length}/{FORUM_BODY_LIMIT}</small>
      <button type="submit" disabled={!ready || Boolean(conflictingDraft) || draft.bodyMarkdown.length > FORUM_BODY_LIMIT}>{submitLabel}</button>
    </fieldset>
  </form>;
}
