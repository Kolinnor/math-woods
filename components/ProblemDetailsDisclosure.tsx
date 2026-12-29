"use client";

import { useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

export function ProblemDetailsDisclosure({ children, locale }: { children: ReactNode; locale: "fr" | "en" }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="secondary problem-compose-details-toggle"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {locale === "fr" ? "Références et autres options" : "References and other options"}
      </button>
      <div
        className="problem-compose-details-body problem-compose-card"
        hidden={!open}
        onInvalidCapture={() => flushSync(() => setOpen(true))}
      >
        {children}
      </div>
    </>
  );
}
