"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LazyMarkdownEditor } from "@/components/markdown/LazyMarkdownEditor";
import { browserUUID } from "@/lib/browser-uuid";
import type { ForumActionState } from "@/lib/actions/forum-actions";
import { FORUM_BODY_LIMIT, FORUM_CATEGORIES, FORUM_TITLE_LIMIT } from "@/lib/forum-policy";
import { forumCopy } from "@/lib/forum-copy";

type Draft = { title: string; bodyMarkdown: string; category: string; language: string };
type ForumComposerProps = {
  action: (state: ForumActionState, data: FormData) => Promise<ForumActionState>;
  locale: "fr" | "en"; userId: number; draftId: string; topicFields?: boolean;
  initial?: Partial<Draft>; version?: number; parentId?: number; expanded?: boolean; submitLabel: string;
};

export function ForumComposer(props: ForumComposerProps) {
  const [revision, setRevision] = useState(0);
  return <ForumComposerForm {...props} key={`${props.userId}:${props.draftId}:${props.version ?? "new"}:${revision}`}
    expanded={revision === 0 ? props.expanded : false} onSaved={() => setRevision(n => n + 1)} />;
}

function ForumComposerForm({ action, locale, userId, draftId, topicFields = false, initial, version, parentId, expanded = true, submitLabel, onSaved }: ForumComposerProps & { onSaved: () => void }) {
  const copy = forumCopy[locale];
  const router = useRouter();
  const [state, submit, pending] = useActionState(async (previous: ForumActionState, data: FormData) => {
    const receipt = submitted.current;
    try {
      const result = await action(previous, data);
      if (result.saved) {
        // Clear before navigation/revalidation can remount the composer. Never
        // remove a newer draft saved by another tab while this request ran.
        try {
          const stored = localStorage.getItem(key);
          if (receipt && (stored === receipt.stored || JSON.stringify(JSON.parse(stored ?? "null")?.draft) === receipt.draft)) {
            localStorage.removeItem(key);
          }
        } catch { /* Storage is optional. */ }
        onSaved();
        if (result.href) router.push(result.href as never);
      } else {
        saving.current = false;
      }
      return result;
    } catch (error) {
      saving.current = false;
      throw error;
    }
  }, { error: "" });
  const [open, setOpen] = useState(expanded);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<Draft>({ title: initial?.title ?? "", bodyMarkdown: initial?.bodyMarkdown ?? "", category: initial?.category ?? "MATH", language: initial?.language ?? locale });
  const [editorValue, setEditorValue] = useState(draft.bodyMarkdown);
  const [editorRevision, setEditorRevision] = useState(0);
  const [conflictingDraft, setConflictingDraft] = useState<Draft | null>(null);
  const key = `mw-forum-draft:${userId}:${draftId}`;
  const token = useRef("");
  const submitted = useRef<{ draft: string; stored: string | null } | null>(null);
  const saving = useRef(false);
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
    if (!ready || conflictingDraft || pending || saving.current) return;
    const timer = setTimeout(() => {
      if (saving.current) return;
      try { localStorage.setItem(key, JSON.stringify({ version, draft })); } catch { /* Keep editing when storage is unavailable. */ }
    }, 250);
    return () => clearTimeout(timer);
  }, [draft, key, ready, version, conflictingDraft, pending]);
  useEffect(() => {
    if (state.error) errorRef.current?.focus();
  }, [state.error]);
  if (!open) return <button type="button" onClick={() => setOpen(true)}>{copy.writeReply}</button>;
  return <form className="forum-composer" aria-busy={pending} onSubmit={event => {
    event.preventDefault();
    if (pending || saving.current || !ready) return;
    const data = new FormData(event.currentTarget);
    data.set("submissionKey", token.current);
    // Read the submitted editor value, including the last keystroke, rather
    // than relying on its deferred onValueChange notification.
    const sentDraft = { ...draft, bodyMarkdown: String(data.get("bodyMarkdown") ?? "") };
    let stored: string | null = null;
    try { stored = localStorage.getItem(key); } catch { /* Storage is optional. */ }
    submitted.current = { draft: JSON.stringify(sentDraft), stored };
    saving.current = true;
    setDraft(sentDraft);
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
