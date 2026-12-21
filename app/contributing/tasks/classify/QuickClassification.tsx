"use client";

import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { DomainErrorContext, useRequiredDomain } from "@/components/ProblemDomainPicker";
import { classifyConceptAction } from "@/lib/actions/concept-actions";
import { classificationCopy } from "@/lib/concept-classification-copy";

export function QuickClassification({ id, version, locale, rateLimit, children }: {
  id: number;
  version: number;
  locale: "fr" | "en";
  rateLimit: string;
  children: ReactNode;
}) {
  const copy = classificationCopy(locale);
  const domain = useRequiredDomain(copy.invalid);
  const panelId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function close() {
    setOpen(false);
    domain.clear();
    setError("");
    button.current?.focus();
  }

  return <>
    <button type="button" className="secondary classify-toggle" ref={button} aria-expanded={open}
      aria-controls={open ? panelId : undefined} disabled={pending}
      onClick={() => open ? close() : setOpen(true)}>
      {copy.classify}
    </button>
    {open && <form id={panelId} className="classify-form" aria-busy={pending} onSubmit={event => {
      event.preventDefault();
      if (pending) return;
      const data = new FormData(event.currentTarget);
      setError("");
      if (!domain.validate(data)) return;
      startTransition(async () => {
        const result = await classifyConceptAction(id, version, data);
        if (result === "saved") close();
        else setError(result === "rate-limit" ? rateLimit : copy[result]);
      });
    }}>
      <fieldset disabled={pending}>
        <DomainErrorContext.Provider value={domain.error}>
          {children}
        </DomainErrorContext.Provider>
        {error && <p role="alert" className="error-text">{error}</p>}
        <div className="classify-actions">
          <button type="button" className="secondary" onClick={close}>{copy.cancel}</button>
          <button type="submit">{copy.save}</button>
        </div>
      </fieldset>
    </form>}
  </>;
}
