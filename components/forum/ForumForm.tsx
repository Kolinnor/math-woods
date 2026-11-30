"use client";

import { startTransition, useActionState, useEffect, useRef, type ReactNode } from "react";
import type { ForumActionState } from "@/lib/actions/forum-actions";

export function ForumForm({ action, children, success, className }: {
  action: (state: ForumActionState, data: FormData) => Promise<ForumActionState>;
  children: ReactNode; success?: string; className?: string;
}) {
  const [state, submit, pending] = useActionState(action, { error: "" });
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.error) errorRef.current?.focus();
  }, [state]);
  return <form className={className} aria-busy={pending} onSubmit={event => {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => submit(data));
  }}>
    {state.error && <p className="quality-banner" role="alert" tabIndex={-1} ref={errorRef}>{state.error}</p>}
    {state.saved && success && <p role="status">{success}</p>}
    <fieldset disabled={pending} className="contents">{children}</fieldset>
  </form>;
}
