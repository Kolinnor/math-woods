"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { historyCopy } from "@/lib/content-history";
import { rememberHistoryReading } from "@/lib/history-reading-state";

export function ContentHistorySection({ html, spoiler = false, locale, remember = false, kind }: {
  html: string; spoiler?: boolean; locale: string; remember?: boolean; kind?: "concept" | "problem";
}) {
  const [revealed, setRevealed] = useState(false);
  const details = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();
  useLayoutEffect(() => { setRevealed(false); }, [html, pathname]);
  useLayoutEffect(() => {
    if (!details.current) return;
    if (remember && !spoiler) return rememberHistoryReading(details.current);
    details.current.open = false;
  }, [remember, spoiler, html, pathname]);
  const copy = historyCopy(locale);
  if (!html.trim()) return null;
  return <details ref={details} className="content-history-section zen-hide">
    <summary><span>{kind === "concept" ? copy.conceptTitle : copy.title}</span>{spoiler && <small>{copy.warning}</small>}</summary>
    <div className="content-history-body">
      {spoiler && !revealed
        ? <button type="button" className="secondary" onClick={() => setRevealed(true)}>{copy.reveal}</button>
        : <MarkdownBlock html={html} />}
    </div>
  </details>;
}
