const PREFERENCE_KEY = "math-woods:history-open";
const VIEWS_KEY = "math-woods:history-reading-positions";
const ENTRY_KEY = "mathWoodsHistoryReading";
type View = { open: boolean; y: number; historyOffset: number | null };
let memoryPreference = false;
let memoryViews: Record<string, View> = {};

export function readHistoryOpen() {
  try {
    const stored = window.localStorage.getItem(PREFERENCE_KEY);
    if (stored === "true" || stored === "false") memoryPreference = stored === "true";
  } catch { /* Private browsing may deny even access to localStorage. */ }
  return memoryPreference;
}

function saveHistoryOpen(open: boolean) {
  memoryPreference = open;
  try { window.localStorage.setItem(PREFERENCE_KEY, String(open)); } catch { /* Keep the in-memory preference. */ }
}

function readView(id: string): View | null {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(VIEWS_KEY) ?? "{}");
    if (stored && typeof stored === "object" && !Array.isArray(stored)) memoryViews = stored;
  } catch { /* Navigation still works without browser storage. */ }
  const view = memoryViews[id];
  return view && typeof view.open === "boolean" && Number.isFinite(view.y) && view.y >= 0
    && (view.historyOffset === null || Number.isFinite(view.historyOffset)) ? view : null;
}

function saveView(id: string, view: View) {
  // Keep the 50 most recently visited entries, including distinct visits to the same URL.
  delete memoryViews[id];
  memoryViews[id] = view;
  memoryViews = Object.fromEntries(Object.entries(memoryViews).slice(-50));
  try { window.sessionStorage.setItem(VIEWS_KEY, JSON.stringify(memoryViews)); } catch { /* Memory is enough for in-app navigation. */ }
}

/** Attach only to real reading pages, never to editor previews or spoiler sections. */
export function rememberHistoryReading(details: HTMLDetailsElement) {
  const href = window.location.href;
  const state = window.history.state;
  const previous = state?.[ENTRY_KEY];
  const id = previous?.href === href && typeof previous.id === "string"
    ? previous.id : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const existing = readView(id);
  const saved = previous?.href === href ? existing : null;
  try {
    // Preserve Next's router state; never replace the whole history entry.
    window.history.replaceState({ ...state, [ENTRY_KEY]: { id, href } }, "");
  } catch { /* Do not make reading depend on the History API. */ }

  details.open = saved?.open ?? readHistoryOpen();
  let lastOpen = details.open;
  let restoring = Boolean(saved);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let restoreTimer: ReturnType<typeof setTimeout> | undefined;
  let resize: ResizeObserver | undefined;
  const isCurrent = () => window.location.href === href && details.isConnected;
  const persist = () => {
    if (!isCurrent() || restoring) return;
    const top = details.getBoundingClientRect().top + window.scrollY;
    saveView(id, { open: details.open, y: window.scrollY,
      historyOffset: details.open && window.scrollY >= top ? window.scrollY - top : null });
  };
  const stopRestoring = () => {
    restoring = false;
    cancelAnimationFrame(frame);
    resize?.disconnect();
    if (restoreTimer) clearTimeout(restoreTimer);
  };
  const restore = () => {
    if (!saved || !restoring || !isCurrent()) return;
    const top = details.getBoundingClientRect().top + window.scrollY;
    const y = saved.historyOffset === null ? saved.y : top + saved.historyOffset;
    window.scrollTo({ top: y, behavior: "instant" });
  };
  const scheduleRestore = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(restore); };
  const scroll = () => {
    if (restoring) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(persist, 120);
  };
  const toggle = () => {
    if (details.open === lastOpen) return; // Ignore the programmatic restoration toggle.
    lastOpen = details.open;
    stopRestoring();
    saveHistoryOpen(details.open);
    persist();
  };
  const beforeNavigation = () => { if (!restoring) persist(); };
  const interrupt = () => { if (restoring) { stopRestoring(); persist(); } };
  details.addEventListener("toggle", toggle);
  window.addEventListener("scroll", scroll, { passive: true });
  window.addEventListener("pagehide", beforeNavigation);
  document.addEventListener("click", beforeNavigation, true);
  document.addEventListener("visibilitychange", beforeNavigation);
  window.addEventListener("wheel", interrupt, { passive: true });
  window.addEventListener("touchstart", interrupt, { passive: true });
  window.addEventListener("pointerdown", interrupt, { passive: true });
  window.addEventListener("keydown", interrupt);
  if (saved) {
    restore();
    scheduleRestore();
    // Images, fonts and streamed content can change the height after mounting.
    if (typeof ResizeObserver !== "undefined") {
      resize = new ResizeObserver(scheduleRestore);
      resize.observe(document.body);
    }
    restoreTimer = setTimeout(() => { stopRestoring(); persist(); }, 1500);
  } else {
    persist();
  }
  return () => {
    stopRestoring();
    if (timer) clearTimeout(timer);
    // The URL/DOM may already belong to the next page: never save during cleanup.
    details.removeEventListener("toggle", toggle);
    window.removeEventListener("scroll", scroll);
    window.removeEventListener("pagehide", beforeNavigation);
    document.removeEventListener("click", beforeNavigation, true);
    document.removeEventListener("visibilitychange", beforeNavigation);
    window.removeEventListener("wheel", interrupt);
    window.removeEventListener("touchstart", interrupt);
    window.removeEventListener("pointerdown", interrupt);
    window.removeEventListener("keydown", interrupt);
  };
}
