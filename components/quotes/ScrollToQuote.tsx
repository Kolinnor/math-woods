"use client";

import { useEffect } from "react";

// A server action can return the catalogue URL without its fragment.
export function ScrollToQuote({ slug }: { slug: string }) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      document.getElementById("quote-" + slug)?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [slug]);
  return null;
}
