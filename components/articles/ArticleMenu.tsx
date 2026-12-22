"use client";

import { Check, ChevronDown, Flag, Menu, Share2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

export function ArticleMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <>
    <button type="button" className="secondary essay-menu-toggle" aria-expanded={open} aria-controls={id}
      onClick={() => setOpen(!open)}>
      <Menu size={16} aria-hidden="true" />{label}
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    <div id={id} className="essay-menu-panel">{children}</div>
  </>;
}

export function ArticleShare({ href, fr }: { href: string; fr: boolean }) {
  const [copied, setCopied] = useState(false);
  const label = fr ? "Copier le lien" : "Copy link";
  async function copy() {
    const url = new URL(href, location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt(label, url);
    }
  }
  const Icon = copied ? Check : Share2;
  return <button type="button" onClick={copy} title={fr ? "Le lien ne donne pas de droits supplémentaires." : "The link does not grant access."}>
    <span className="problem-rail-action-label">
      <Icon size={16} aria-hidden="true" /><span aria-live="polite">{copied ? (fr ? "Lien copié" : "Link copied") : label}</span>
    </span>
  </button>;
}

export function ArticleCorrection({ fr }: { fr: boolean }) {
  return <a href="#discussion" onClick={event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const correction = document.querySelector<HTMLInputElement>("#discussion input[name=correction]");
    if (correction) correction.checked = true;
    document.querySelector<HTMLTextAreaElement>("#discussion textarea")?.focus({ preventScroll: true });
  }}>
    <span className="problem-rail-action-label"><Flag size={16} aria-hidden="true" />
      <span>{fr ? "Proposer une correction" : "Suggest a correction"}</span>
    </span>
  </a>;
}
