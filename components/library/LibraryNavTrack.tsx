"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/** The scrollable row of library sections; on narrow screens the current section is scrolled into view. */
export function LibraryNavTrack({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const track = ref.current;
    const active = track?.querySelector<HTMLElement>("[aria-current='page']");
    if (!track || !active) return;
    // offsetLeft can refer to an ancestor outside the scroll container.
    const center = () => {
      if (track.scrollWidth <= track.clientWidth) return;
      track.scrollLeft += active.getBoundingClientRect().left - track.getBoundingClientRect().left
        - (track.clientWidth - active.offsetWidth) / 2;
    };
    center();
    const observer = new ResizeObserver(center);
    observer.observe(track);
    observer.observe(active);
    return () => observer.disconnect();
  }, [children]);
  return <div ref={ref} className="library-nav-sections">{children}</div>;
}
