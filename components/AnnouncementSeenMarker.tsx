"use client";

import { useEffect, useRef } from "react";
import { markAnnouncementsSeenAction } from "@/lib/actions/announcement-actions";

export function AnnouncementSeenMarker() {
  const marked = useRef(false);

  useEffect(() => {
    if (marked.current) return;
    marked.current = true;

    // Browsers do not all reveal a fragment inside a closed discussion on reload.
    if (/^#comment-\d+$/.test(window.location.hash)) {
      const comment = document.getElementById(window.location.hash.slice(1));
      const discussion = comment?.closest<HTMLDetailsElement>("details.announcement-discussion");
      if (comment && discussion) {
        discussion.open = true;
        comment.scrollIntoView();
      }
    }

    void markAnnouncementsSeenAction().catch(() => undefined);
  }, []);

  return null;
}
