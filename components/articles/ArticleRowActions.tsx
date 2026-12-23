"use client";

import { ChevronDown, Clock3, Heart, MessageCircle } from "lucide-react";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { ParticleBurstZone } from "@/components/ParticleBurstZone";
import { reactToArticle } from "@/lib/actions/article-actions";
import { loadArticleDiscussion } from "./article-discussion-action";

type Props = { id: number; fr: boolean; own: boolean; liked: boolean; likes: number; later: boolean; comments: number };

// Like an exploration, keep it for later or discuss it without leaving the list.
export function ArticleRowActions({ id, fr, own, comments, ...initial }: Props) {
  const [liked, setLiked] = useState(initial.liked), [likes, setLikes] = useState(initial.likes), [later, setLater] = useState(initial.later);
  const [note, setNote] = useState(""), [pending, start] = useTransition();
  const [open, setOpen] = useState(false), [talk, setTalk] = useState<ReactNode>(null), [missing, setMissing] = useState(false);

  useEffect(() => { setLiked(initial.liked); setLikes(initial.likes); setLater(initial.later); }, [initial.liked, initial.likes, initial.later]);
  // Loaded when opened, then again when a comment is added or deleted.
  useEffect(() => {
    if (!open) return;
    let stale = false;
    setMissing(false);
    loadArticleDiscussion(id).then(content => { if (!stale) setTalk(content); }, () => { if (!stale) setMissing(true); });
    return () => { stale = true; };
  }, [open, id, comments]);

  const send = (kind: "like" | "save", active: boolean, show: (active: boolean) => void) => {
    setNote("");
    show(active);
    start(async () => {
      try { await reactToArticle(id, kind, active); } catch { show(!active); setNote(fr ? "Enregistrement impossible. Réessayez." : "Unable to save. Try again."); }
    });
  };
  const likeLabel = fr ? "J’aime" : "Like", ownLabel = fr ? "Vous ne pouvez pas aimer votre propre exploration." : "You cannot like your own exploration.", laterLabel = fr ? "À voir plus tard" : "Watch later";
  return <>
    <div className="essay-row-actions">
      {own ? <button type="button" className="problem-favorite-count" title={ownLabel} aria-label={`${fr ? "Mentions J’aime" : "Likes"} : ${likes}. ${ownLabel}`} onClick={() => setNote(ownLabel)}>
          <Heart size={15} aria-hidden />{likes}
        </button>
        : <ParticleBurstZone kind="heart" active={!liked}>
          <button type="button" className={"problem-favorite-count" + (liked ? " problem-favorite-count-own" : "")} aria-pressed={liked} disabled={pending}
            title={likeLabel} aria-label={likeLabel} onClick={() => send("like", !liked, active => { setLiked(active); setLikes(count => Math.max(0, count + (active ? 1 : -1))); })}>
            <Heart size={15} fill={liked ? "currentColor" : "none"} aria-hidden />{likes}
          </button>
        </ParticleBurstZone>}
      <ParticleBurstZone kind="confetti" active={!later}>
        <button type="button" className="problem-favorite-count essay-later" aria-pressed={later} disabled={pending} onClick={() => send("save", !later, setLater)}>
          <Clock3 size={15} aria-hidden />{laterLabel}
        </button>
      </ParticleBurstZone>
      <button type="button" className="problem-favorite-count essay-talk" aria-expanded={open} aria-controls={open ? "talk-" + id : undefined} onClick={() => setOpen(!open)}>
        <MessageCircle size={15} aria-hidden />Discussion ({comments})<ChevronDown size={14} aria-hidden />
      </button>
      </div>
    <span role="status" className="essay-row-note">{note}</span>
    {open && <div className="essay-row-talk" id={"talk-" + id}>
      {missing ? <p className="muted">{fr ? "Discussion indisponible. Réessayez." : "Discussion unavailable. Try again."}</p>
        : talk ?? <p className="muted">{fr ? "Chargement…" : "Loading…"}</p>}
    </div>}
  </>;
}
