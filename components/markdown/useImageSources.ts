"use client";

import { useEffect, useState } from "react";

type Book = {
  id: number; title: string; href: string;
  pages: { id: number; title: string; href: string }[];
};
type ResponseData = { allowed: boolean; book?: Book; results?: { id: number; title: string; info: string }[] };

export function useImageSources(id?: number, query = "", check = false) {
  const [state, setState] = useState<{ path: string; data?: ResponseData; failed?: boolean }>();
  const path = id ? "?id=" + id : query.trim().length >= 2 ? "?q=" + encodeURIComponent(query.trim()) : "";
  useEffect(() => {
    if (!id && !check) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/library/image-sources" + path, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setState({ path, data });
      } catch {
        if (!controller.signal.aborted) setState({ path, failed: true });
      }
    }, path.startsWith("?q=") ? 250 : 0);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, id, check]);
  return state?.path === path ? state : undefined;
}
