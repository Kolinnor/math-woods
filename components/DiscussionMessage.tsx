"use client";

import { useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { Ellipsis, Flag, Link2, Pencil, Reply, ThumbsUp, Trash2 } from "lucide-react";
import { AutoClosingDetails } from "@/components/AutoClosingDetails";
import { DiscussionComposer } from "@/components/DiscussionComposer";
import { reportMessageAction, setMessageVoteAction } from "@/lib/actions/discussion-message-actions";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import type { DiscussionTarget } from "@/lib/discussion-follow-policy";
import type { DiscussionLocale, EditMessage, PublishMessage } from "@/lib/discussion-messages";
import type { DiscussionReplyPreview } from "@/lib/discussion-reply-preview";

type Vote = { active: boolean; count: number };
type Props = {
  target: DiscussionTarget;
  locale: DiscussionLocale;
  message: DiscussionReplyPreview;
  author: ReactNode;
  children: ReactNode;
  hint: boolean;
  vote: Vote;
  draftKey: string;
  publish?: PublishMessage;
  edit?: EditMessage;
};

function MessageVote({ target, id, initial, fr }: { target: DiscussionTarget; id: number; initial: Vote; fr: boolean }) {
  const [saved, setSaved] = useState(initial);
  const [vote, optimistic] = useOptimistic(saved);
  const [pending, transition] = useTransition();
  const [failed, setFailed] = useState(false);
  const label = vote.active ? (fr ? "Retirer le vote utile" : "Remove useful vote")
    : (fr ? "Marquer comme utile" : "Mark as useful");
  return <>
    <button type="button" className={`discussion-useful-button${vote.active ? " is-active" : ""}`}
      title={label} aria-label={`${label} (${vote.count})`} aria-pressed={vote.active} disabled={pending}
      onClick={() => {
        if (pending) return;
        const active = !vote.active;
        setFailed(false);
        transition(async () => {
          optimistic({ active, count: vote.count + (active ? 1 : -1) });
          try {
            const count = await setMessageVoteAction(target, id, active);
            setSaved({ active, count });
          } catch (error) {
            unstable_rethrow(error);
            setFailed(true);
          }
        });
      }}>
      <ThumbsUp size={16} aria-hidden="true" />
      {vote.count > 0 && <span>{vote.count}</span>}
    </button>
    {failed && <span className="discussion-vote-error" role="alert">
      {fr ? "Vote non enregistré. Réessayez." : "Vote not saved. Please try again."}
    </span>}
  </>;
}

export function DiscussionMessage({ target, locale, message, author, children, hint, vote, draftKey, publish, edit }: Props) {
  const fr = locale === "fr";
  const prefix = target.kind === "proof" ? "comment" : "post";
  const anchor = `${prefix}-${message.id}`;
  const [panel, setPanel] = useState<"reply" | "edit" | "report" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [posted, setPosted] = useState<number>();
  const [pending, transition] = useTransition();
  const busy = pending || sending;
  const article = useRef<HTMLElement>(null);
  const replyButton = useRef<HTMLButtonElement>(null);
  const replyLabel = fr ? "Répondre" : "Reply";
  const reportLabel = fr ? "Signaler" : "Report";
  const actionsLabel = fr ? "Autres actions" : "More actions";

  function closePanel() {
    const trigger = panel === "reply" ? replyButton.current : article.current?.querySelector("summary");
    setPanel(null);
    setError("");
    requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
  }
  function openPanel(next: NonNullable<typeof panel>) {
    setError("");
    setNotice("");
    setPosted(undefined);
    setPanel(next);
  }
  async function copyLink() {
    setError("");
    setPosted(undefined);
    try {
      await navigator.clipboard.writeText(`${location.origin}${location.pathname}#${anchor}`);
      setNotice(fr ? "Lien copié." : "Link copied.");
    } catch {
      setNotice("");
      setError(fr ? "Impossible de copier le lien." : "Could not copy the link.");
    }
  }
  function remove() {
    if (!edit || busy || !window.confirm(fr ? "Supprimer définitivement ce message ?" : "Permanently delete this message?")) return;
    const node = article.current;
    const next = node?.nextElementSibling ?? node?.previousElementSibling ?? node?.closest(".discussion-thread");
    transition(async () => {
      try {
        await edit.remove();
        if (next instanceof HTMLElement) next.focus({ preventScroll: true });
      } catch (cause) {
        unstable_rethrow(cause);
        setError(fr ? "Impossible de supprimer ce message." : "Could not delete this message.");
      }
    });
  }

  return (
    <article id={anchor} ref={article} tabIndex={-1} className={`discussion-post${hint ? " discussion-post-hint" : ""}`}>
      <header className="discussion-post-header">
        <div className="discussion-post-author">{author}</div>
        <div className="discussion-post-header-actions">
          {publish && <MessageVote key={`${vote.count}:${vote.active}`} initial={vote} id={message.id} target={target} fr={fr} />}
          {publish && (
            <button type="button" ref={replyButton} disabled={busy} className="discussion-text-action"
              aria-expanded={panel === "reply"} aria-label={replyLabel} title={replyLabel}
              onClick={() => panel === "reply" ? closePanel() : openPanel("reply")}>
              <Reply size={17} aria-hidden="true" /><span>{replyLabel}</span>
            </button>
          )}
          <AutoClosingDetails className="discussion-more">
            <summary title={actionsLabel} aria-label={actionsLabel}><Ellipsis size={19} aria-hidden="true" /></summary>
            <div className="discussion-popover">
              <button type="button" data-close-details onClick={copyLink}><Link2 size={15} />{fr ? "Copier le lien" : "Copy link"}</button>
              {edit && <>
                <button type="button" disabled={busy} data-close-details onClick={() => openPanel("edit")}>
                  <Pencil size={15} />{hint ? (fr ? "Modifier l’indication" : "Edit hint") : (fr ? "Modifier" : "Edit")}
                </button>
                <button type="button" disabled={busy} className="discussion-delete-action" data-close-details onClick={remove}>
                  <Trash2 size={15} />{hint ? (fr ? "Supprimer l’indication" : "Delete hint") : (fr ? "Supprimer" : "Delete")}
                </button>
              </>}
              {publish && !edit && (
                <button type="button" disabled={busy} data-close-details onClick={() => openPanel("report")}><Flag size={15} />{reportLabel}</button>
              )}
            </div>
          </AutoClosingDetails>
        </div>
      </header>
      {panel === "edit" && edit ? (
        <DiscussionComposer action={edit.update} initialValue={edit.markdown} locale={locale}
          draftKey={`${draftKey}:edit:${message.id}`} anchorPrefix={prefix} onSending={setSending} onClose={closePanel} />
      ) : <div className="discussion-post-body">{children}</div>}
      {panel === "reply" && publish && (
        <DiscussionComposer action={publish} reply={message} locale={locale} anchorPrefix={prefix}
          draftKey={`${draftKey}:reply-to:${message.id}`}
          onSending={setSending} onClose={id => { closePanel(); setPosted(id); }} />
      )}
      {panel === "report" && (
        <form className="discussion-inline-form discussion-report" aria-busy={pending} onSubmit={event => {
          event.preventDefault();
          if (pending) return;
          const data = new FormData(event.currentTarget);
          if (!String(data.get("reason")).trim()) {
            setError(fr ? "Indiquez le motif du signalement." : "Please explain why you are reporting this message.");
            return;
          }
          transition(async () => {
            try {
              await reportMessageAction(target, message.id, data);
              closePanel();
              setNotice(fr ? "Signalement envoyé." : "Report submitted.");
            } catch (cause) {
              unstable_rethrow(cause);
              setError(fr ? "Signalement non envoyé. Réessayez." : "Report not sent. Please try again.");
            }
          });
        }}>
          <label>{fr ? "Motif du signalement" : "Reason for reporting"}
            <textarea name="reason" autoFocus required maxLength={CONTENT_LIMITS.longNote} rows={2} disabled={pending} />
          </label>
          <div className="discussion-composer-actions">
            <button type="button" className="secondary" disabled={pending} onClick={closePanel}>{fr ? "Annuler" : "Cancel"}</button>
            <button disabled={pending} type="submit">{fr ? "Envoyer le signalement" : "Submit report"}</button>
          </div>
        </form>
      )}
      {error && <p className="discussion-error" role="alert">{error}</p>}
      {(notice || posted) && <p className="discussion-feedback" role="status">
        {posted ? <>{fr ? "Réponse publiée" : "Reply posted"} · <a href={`#${prefix}-${posted}`}>{fr ? "Voir" : "View"}</a></> : notice}
      </p>}
    </article>
  );
}
