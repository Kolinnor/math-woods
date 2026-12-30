"use client";

import { Bold, ExternalLink, Italic, Link2, Sigma, Underline } from "lucide-react";
import { useId, useRef, useState } from "react";
import { figureCaptionHtml } from "@/lib/figure-caption";
import { CAPTION_LIMIT } from "@/lib/markdown-images";

export type CaptionLinkTarget = {
  input: HTMLTextAreaElement;
  from: number;
  to: number;
  external: boolean;
  replace: (markup: string) => void;
};

type Props = {
  value: string;
  fr: boolean;
  onChange: (value: string) => void;
  openLink: (target: CaptionLinkTarget) => void;
};

export function CaptionEditor({ value, fr, onChange, openLink }: Props) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [tooLong, warn] = useState(false);
  const formats = [
    [Bold, "**", fr ? "Gras" : "Bold"],
    [Italic, "*", fr ? "Italique" : "Italic"],
    [Underline, "_", fr ? "Souligné" : "Underline"],
    [Sigma, "$", "LaTeX"]
  ] as const;

  function selection() {
    const input = field.current!;
    const selected = value.slice(input.selectionStart, input.selectionEnd);
    const from = input.selectionStart + (selected.trim() ? selected.length - selected.trimStart().length : 0);
    const to = selected.trim() ? from + selected.trim().length : input.selectionEnd;
    return { input, from, to };
  }

  function replace(from: number, to: number, markup: string, start = markup.length, end = start) {
    const next = value.slice(0, from) + markup + value.slice(to);
    warn(next.length > CAPTION_LIMIT);
    if (next.length > CAPTION_LIMIT) return;
    // Restore the selection immediately so another toolbar action cannot
    // race a delayed focus or selection change.
    const input = field.current!;
    input.focus();
    input.setRangeText(markup, from, to);
    input.setSelectionRange(from + start, from + end);
    onChange(next);
  }

  function format(marker: string) {
    const { from, to } = selection();
    const text = value.slice(from, to);
    const n = marker.length;
    const before = value.slice(0, from), after = value.slice(to);
    const boldOnly = marker === "*" && before.endsWith("**") && !before.endsWith("***");
    if (!boldOnly && before.endsWith(marker) && after.startsWith(marker)) {
      replace(from - n, to + n, text, 0, text.length);
    } else {
      replace(from, to, marker + text + marker, n, n + text.length);
    }
  }

  function link(external = false) {
    const { input, from, to } = selection();
    openLink({ input, from, to, external, replace: markup => replace(from, to, markup) });
  }

  const internalLabel = fr ? "Lien interne" : "Internal link";
  const externalLabel = fr ? "Lien externe" : "External link";
  return <div className="mw-caption-editor">
    <div className="mw-caption-bar">
      <label htmlFor={id}>{fr ? "Légende" : "Caption"}</label>
      <div role="group" aria-label={fr ? "Mise en forme de la légende" : "Caption formatting"}
        onMouseDown={event => event.preventDefault()}>
        {formats.map(([Icon, marker, label]) =>
          <button key={marker} type="button" className="secondary" aria-label={label} title={label}
            onClick={() => format(marker)}><Icon size={16} /></button>)}
        <button type="button" className="secondary" aria-label={internalLabel} title={internalLabel}
          onClick={() => link()}><Link2 size={16} /></button>
        <button type="button" className="secondary" aria-label={externalLabel} title={externalLabel}
          onClick={() => link(true)}><ExternalLink size={16} /></button>
      </div>
    </div>
    <textarea id={id} ref={field} rows={3} maxLength={CAPTION_LIMIT} value={value}
      placeholder={fr ? "Ex. Le triangle $ABC$" : "E.g. Triangle $ABC$"}
      onChange={event => { warn(false); onChange(event.target.value); }}
      onContextMenu={event => {
        if (event.currentTarget.selectionStart === event.currentTarget.selectionEnd) return;
        event.preventDefault();
        link();
      }}
      onKeyDown={event => {
        if (!(event.metaKey || event.ctrlKey) || event.altKey || event.nativeEvent.isComposing) return;
        const key = event.key.toLowerCase();
        if (!["b", "i", "u", "k"].includes(key)) return;
        event.preventDefault();
        if (key === "k") link();
        else format(key === "b" ? "**" : key === "i" ? "*" : "_");
      }} />
    {tooLong && <small role="alert">{fr ? `La légende dépasserait la limite de ${CAPTION_LIMIT} caractères.`
      : `This would exceed the ${CAPTION_LIMIT}-character caption limit.`}</small>}
    {value && <div className="mw-figure-sample" onClick={event => event.preventDefault()}
      dangerouslySetInnerHTML={{ __html: figureCaptionHtml(value) }} />}
  </div>;
}
