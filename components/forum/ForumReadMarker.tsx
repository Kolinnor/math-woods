"use client";

import { useEffect } from "react";
import { markForumReadAction } from "@/lib/actions/forum-actions";

export function ForumReadMarker({ topicId, lastRead, page }: { topicId: number; lastRead: number; page: number }) {
  useEffect(() => {
    let seen = lastRead;
    let sent = lastRead;
    let timer: ReturnType<typeof setTimeout>;
    const observer = new IntersectionObserver(entries => {
      if (document.visibilityState !== "visible") return;
      for (const entry of entries) if (entry.isIntersecting) seen = Math.max(seen, Number((entry.target as HTMLElement).dataset.forumRead));
      if (seen <= sent) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (document.visibilityState !== "visible") return;
        sent = seen;
        void markForumReadAction(topicId, sent).catch(() => { sent = lastRead; });
      }, 800);
    });
    document.querySelectorAll("[data-forum-read]").forEach(element => observer.observe(element));
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, [topicId, lastRead, page]);
  return null;
}
