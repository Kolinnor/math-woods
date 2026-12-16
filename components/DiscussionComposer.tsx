"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { Send } from "lucide-react";
import { LazyMarkdownEditor } from "@/components/markdown/LazyMarkdownEditor";
import { LanguageField } from "@/components/LanguageField";
import { DiscussionReplyQuote } from "@/components/DiscussionReplyQuote";
import { browserUUID } from "@/lib/browser-uuid";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import { clearAcknowledgedEditorDrafts } from "@/lib/editor-draft-receipts";
import type { DiscussionLocale } from "@/lib/discussion-messages";
import type { DiscussionReplyPreview } from "@/lib/discussion-reply-preview";

type ComposerProps = {
  locale: DiscussionLocale;
  draftKey: string;
  anchorPrefix: "post" | "comment";
  action: (data: FormData) => Promise<number | void>;
  reply?: DiscussionReplyPreview;
  initialValue?: string;
  onClose?: (savedId?: number) => void;
  onSending?: (sending: boolean) => void;
};

export function DiscussionComposer({ action, reply, locale, draftKey, anchorPrefix, initialValue, onClose, onSending }: ComposerProps) {
  const inline = Boolean(onClose);
  const fr = locale === "fr";
  const editing = initialValue !== undefined;
  const [pending, transition] = useTransition();
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState<number>();
  const [value, setValue] = useState(initialValue ?? "");
  const form = useRef<HTMLFormElement>(null);
  const sending = useRef(false);
  const submission = useRef<{ key: string; text: string; language: string } | null>(null);
  const tooLong = value.trim().length > CONTENT_LIMITS.discussionPost;
  const title = editing ? (fr ? "Modifier le message" : "Edit message")
    : reply ? (fr ? "Répondre" : "Reply")
    : (fr ? "Ajouter à la discussion" : "Add to the discussion");

  useEffect(() => {
    const node = form.current;
    if (!node || !inline) return;
    // The lazy editor mounts after the form. Focus it once, never on a rerender.
    const focusEditor = () => {
      const field = node.querySelector<HTMLElement>(".cm-content");
      if (!field) return false;
      field.focus();
      return true;
    };
    if (focusEditor()) return;
    const observer = new MutationObserver(() => { if (focusEditor()) observer.disconnect(); });
    observer.observe(node, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [inline]);

  useEffect(() => {
    if (!savedId || pending) return;
    const node = document.getElementById(`${anchorPrefix}-${savedId}`);
    if (!node) return;
    node.classList.add("is-new");
    node.scrollIntoView({ block: "nearest" });
    node.focus({ preventScroll: true });
    const timer = setTimeout(() => node.classList.remove("is-new"), 2000);
    return () => { clearTimeout(timer); node.classList.remove("is-new"); };
  }, [anchorPrefix, savedId, pending]);

  return (
    <form ref={form} className={onClose ? "discussion-inline-form discussion-reply-form" : "discussion-composer"}
      aria-label={title} aria-busy={pending}
      onSubmit={event => {
        event.preventDefault();
        if (sending.current || pending) return;
        const data = new FormData(event.currentTarget);
        const text = String(data.get("bodyMarkdown") ?? "");
        if (!text.trim() || text.trim().length > CONTENT_LIMITS.discussionPost) return;
        if (reply) data.set("parentId", String(reply.id));
        if (!editing) {
          const language = String(data.get("language") ?? "");
          if (submission.current?.text !== text || submission.current.language !== language) {
            submission.current = { key: browserUUID(), text, language };
          }
          data.set("submissionKey", submission.current.key);
        }
        sending.current = true;
        onSending?.(true);
        setError("");
        transition(async () => {
          try {
            const id = await action(data);
            clearAcknowledgedEditorDrafts();
            submission.current = null;
            if (onClose) onClose(typeof id === "number" ? id : undefined);
            else if (typeof id === "number") {
              setValue("");
              setSavedId(id);
            }
          } catch (cause) {
            unstable_rethrow(cause);
            setError(fr ? "Envoi impossible. Votre texte est conservé. Réessayez dans un instant."
              : "Could not save your message. Your text is preserved. Please try again shortly.");
          } finally {
            sending.current = false;
            onSending?.(false);
          }
        });
      }}>
      {!onClose && <h2>{title}</h2>}
      {reply && <DiscussionReplyQuote reply={reply} anchorPrefix={anchorPrefix} locale={locale} />}
      <div inert={pending} className="discussion-editor">
        <LazyMarkdownEditor key={savedId ?? "new"} name="bodyMarkdown" ariaLabel={title}
          initialValue={initialValue ?? ""} minHeight={onClose ? "4.5rem" : "6rem"} lineNumbers={false}
          draftKey={draftKey} confirmDraftSave onValueChange={setValue} />
      </div>
      {(error || tooLong) && <p className="discussion-error" role="alert">
        {tooLong ? (fr ? "Limitez votre message à 10 000 caractères." : "Please limit your message to 10,000 characters.") : error}
      </p>}
      <div className="discussion-composer-actions">
        {anchorPrefix === "comment" && !editing && <LanguageField defaultValue={locale} label={fr ? "Langue" : "Language"} />}
        <div className="discussion-submit-buttons">
          {onClose && <button type="button" className="secondary" disabled={pending} onClick={() => onClose()}>
            {fr ? "Annuler" : "Cancel"}
          </button>}
          <button type="submit" disabled={pending || !value.trim() || tooLong}>
            {!editing && <Send size={15} aria-hidden="true" />}
            {pending ? (fr ? "Envoi…" : "Sending…") : editing ? (fr ? "Enregistrer" : "Save")
              : reply ? (fr ? "Répondre" : "Reply") : (fr ? "Publier" : "Post")}
          </button>
        </div>
      </div>
    </form>
  );
}
