"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Fragment, ReactNode, useEffect, useRef, useState, useTransition } from "react";

type LiveSearchFormProps = {
  action?: string;
  children: ReactNode;
  className?: string;
  debounceMs?: number;
  persistKey?: string;
  resetHref?: string;
  resetLabel?: string;
  updatingLabel?: string;
};

export function saveSearchFilters(persistKey: string | undefined, query: string) {
  if (!persistKey) return;
  const storageKey = `math-woods:filters:${persistKey}`;
  if (query) sessionStorage.setItem(storageKey, query);
  else sessionStorage.removeItem(storageKey);
}

export function LiveSearchForm({
  action,
  children,
  className,
  debounceMs = 250,
  persistKey,
  resetHref,
  resetLabel,
  updatingLabel = "Updating results"
}: LiveSearchFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const restoredRef = useRef(false);
  const resetPendingRef = useRef(false);
  const [resetVersion, setResetVersion] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const resetTarget = resetHref || action || pathname;
  const currentQuery = searchParams.toString();
  const atResetTarget = (currentQuery ? `${pathname}?${currentQuery}` : pathname) === resetTarget;

  useEffect(() => {
    if (!persistKey || restoredRef.current) return;
    restoredRef.current = true;

    if (currentQuery) return;
    const savedQuery = sessionStorage.getItem(`math-woods:filters:${persistKey}`);
    if (!savedQuery) return;
    const targetPath = action || pathname;
    startTransition(() => router.replace(`${targetPath}?${savedQuery}` as never, { scroll: false }));
  }, [action, currentQuery, pathname, persistKey, router]);

  useEffect(() => {
    if (currentQuery) saveSearchFilters(persistKey, currentQuery);
  }, [currentQuery, persistKey]);

  useEffect(() => {
    if (!resetPendingRef.current || !atResetTarget) return;
    resetPendingRef.current = false;
    // A native reset can restore the select values from a filtered link.
    // Recreate the fields with the new server defaults after navigation.
    setResetVersion(version => version + 1);
  }, [atResetTarget]);

  const updateUrl = () => {
    const form = formRef.current;
    if (!form) return;

    const targetPath = action || pathname;
    const nextParams = targetPath === pathname ? new URLSearchParams(currentQuery) : new URLSearchParams();
    const namedControls = Array.from(form.elements).filter((element): element is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement => {
      return "name" in element && Boolean(element.name) && element instanceof HTMLElement;
    });
    const names = new Set(namedControls.map((element) => element.name));
    for (const name of names) nextParams.delete(name);
    if (!names.has("page")) nextParams.delete("page");

    const data = new FormData(form);
    for (const [name, value] of data.entries()) {
      const stringValue = String(value).trim();
      if (stringValue) nextParams.append(name, stringValue);
    }

    const query = nextParams.toString();
    const nextUrl = query ? `${targetPath}?${query}` : targetPath;
    saveSearchFilters(persistKey, query);
    startTransition(() => router.replace(nextUrl as never, { scroll: false }));
  };

  const scheduleUpdate = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(updateUrl, debounceMs);
  };

  const submitNow = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (timerRef.current) clearTimeout(timerRef.current);
    updateUrl();
  };

  const resetFilters = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    saveSearchFilters(persistKey, "");
    resetPendingRef.current = !atResetTarget;
    if (atResetTarget) formRef.current?.reset();
    startTransition(() => router.replace(resetTarget as never, { scroll: false }));
  };

  return (
    <form
      ref={formRef}
      action={action}
      aria-busy={isPending}
      className={className}
      onChange={scheduleUpdate}
      onInput={scheduleUpdate}
      onSubmit={submitNow}
    >
      {resetLabel ? (
        <div className="live-search-reset-row">
          <button className="live-search-reset" type="button" onClick={resetFilters}>
            {resetLabel}
          </button>
        </div>
      ) : null}
      <Fragment key={resetVersion}>{children}</Fragment>
      <span className="sr-only" role="status" aria-live="polite">
        {isPending ? updatingLabel : ""}
      </span>
    </form>
  );
}
