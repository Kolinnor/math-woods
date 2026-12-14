"use client";

import { useEffect, useRef } from "react";
import { withConceptNote } from "@/lib/concept-note";

export function ConceptNoteField({ initial, locale }: { initial: string; locale: "fr" | "en" }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const field = input.current;
    const form = field?.form;
    if (!field || !form) return;
    function serialize({ formData }: FormDataEvent) {
      const body = formData.get("bodyMarkdown");
      if (typeof body === "string" && field) formData.set("bodyMarkdown", withConceptNote(body, field.value));
    }
    form.addEventListener("formdata", serialize);
    return () => form.removeEventListener("formdata", serialize);
  }, []);
  const fr = locale === "fr";
  return (
    <details className="concept-note-field text-sm" open={Boolean(initial)}>
      <summary>{fr ? "Note d’homonymie (facultative)" : "Disambiguation note (optional)"}</summary>
      <label className="grid gap-1 mt-2">
        {fr ? "Cette note apparaîtra au-dessus du concept." : "This note will appear above the article."}
        <input ref={input} defaultValue={initial} maxLength={500}
          placeholder={fr ? "Pour la branche des mathématiques, voir [[Topologie]]." : "For the branch of mathematics, see [[Topology]]."} />
      </label>
    </details>
  );
}
