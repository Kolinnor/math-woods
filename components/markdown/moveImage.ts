import { runScopeHandlers, type EditorView } from "@codemirror/view";
import { horizontalPosition, isWrapped, MAX_WRAP_ROWS, MAX_WRAP_WIDTH, wrapFigure, type FigureOptions } from "@/lib/markdown-images";

type Source = { from: number; to: number; width: number; options: FigureOptions; markdown: string };
type Drop = { position: number; x?: number; rows?: number };

export function attachImageMove(view: EditorView, figure: HTMLElement, image: HTMLImageElement,
  handle: HTMLButtonElement, source: Source, markup: (width: number, figure: FigureOptions) => string, configure: () => void) {
  const { from, to, width, options, markdown } = source;
  const wrapWidth = width > MAX_WRAP_WIDTH ? 38 : width;

  // Change position and move the Markdown in one transaction. Never split the
  // paragraph (which may contain math, links or code) to reach a wrapped row.
  function move({ position, x, rows }: Drop, keyboard = false) {
    const doc = view.state.doc, line = doc.lineAt(from);
    if (!figure.isConnected || doc.sliceString(from, to) !== markdown) return;
    let start = from, end = to;
    if (line.from === from && line.to === to) {
      if (end < doc.length) end++;
      else if (start) start--;
    }
    const here = position >= start && position <= end;
    const unchanged = x === undefined || (isWrapped(options) && x === horizontalPosition(options)
      && (rows === undefined || rows === (options.rows ?? 0)));
    const next = unchanged ? markdown : markup(wrapWidth, wrapFigure(options, x, rows));
    if (here && next === markdown) return;
    const prefix = position && doc.sliceString(position - 1, position) !== "\n" ? "\n" : "";
    const suffix = position < doc.length ? "\n" : "";
    const anchor = here ? from : position - (position > to ? end - start : 0) + prefix.length;
    const changes = here ? { from, to, insert: next } :
      [{ from: start, to: end }, { from: position, insert: prefix + next + suffix }];
    view.dispatch({ changes, selection: { anchor }, scrollIntoView: keyboard, userEvent: "move.image" });
    view.focus();
    if (keyboard) {
      const node = view.domAtPos(anchor).node;
      const lineDOM = (node instanceof Element ? node : node.parentElement)?.closest(".cm-line");
      lineDOM?.querySelector<HTMLButtonElement>(".cm-md-image-move")?.focus({ preventScroll: true });
    }
  }

  handle.addEventListener("keydown", event => {
    // Widget key events don't normally reach CodeMirror. Retain undo/redo
    // while the handle has focus for repeated arrow presses.
    if ((event.ctrlKey || event.metaKey) && /^[zy]$/i.test(event.key)) {
      if (runScopeHandlers(view, event, "editor")) {
        event.preventDefault();
        event.stopPropagation();
        view.focus();
      }
      return;
    }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const doc = view.state.doc, n = doc.lineAt(from).number;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const step = event.shiftKey ? 1 : 5;
      move({ position: from, x: horizontalPosition(options) + (event.key === "ArrowLeft" ? -step : step) }, true);
    }
    if (event.key === "ArrowUp" && n > 1) move({ position: doc.line(n - 1).from }, true);
    if (event.key === "ArrowDown" && n < doc.lines) move({ position: n + 1 === doc.lines ? doc.length : doc.line(n + 2).from }, true);
  });

  let dragged = false;
  image.addEventListener("click", () => { if (!dragged) configure(); });
  image.addEventListener("pointerdown", begin);
  handle.addEventListener("pointerdown", begin);

  function begin(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary) return;
    dragged = false;
    const direct = event.currentTarget === image;
    // Keep ordinary touch scrolling on the photo. The move handle also works by touch.
    if (direct && event.pointerType === "touch") return;
    event.stopPropagation();
    event.preventDefault();
    const doc = view.state.doc;
    const origin = image.getBoundingClientRect();
    const grabX = Math.max(0, Math.min(1, (event.clientX - origin.left) / origin.width));
    const grabY = direct ? event.clientY - origin.top : 0;
    const marker = document.createElement("div");
    marker.className = "mw-figure-drop";
    marker.setAttribute("aria-hidden", "true");
    marker.append(image.cloneNode());
    let target: Drop | null = null;
    const controller = new AbortController();
    const listener = { signal: controller.signal };
    function finish() {
      marker.remove();
      figure.classList.remove("cm-md-image-moving");
      controller.abort();
    }
    function preview(e: PointerEvent) {
      if (e.pointerId !== event.pointerId) return;
      if (view.state.doc !== doc || !figure.isConnected) return finish();
      const dx = e.clientX - event.clientX, dy = e.clientY - event.clientY;
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      if (!dragged) {
        dragged = true;
        figure.classList.add("cm-md-image-moving");
        document.body.append(marker);
      }
      const bounds = view.contentDOM.getBoundingClientRect();
      target = null;
      marker.hidden = true;
      if (e.clientX < bounds.left - 20 || e.clientX > bounds.right + 20 ||
          e.clientY < bounds.top - 24 || e.clientY > bounds.bottom + 24) return;
      const lineDOM = figure.closest(".cm-line")!;
      const box = lineDOM.getBoundingClientRect(), style = getComputedStyle(lineDOM);
      const left = box.left + parseFloat(style.paddingLeft);
      const column = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const floating = isWrapped(options) || Math.abs(dx) >= 5;
      const size = floating ? column * wrapWidth / 100 : origin.width;
      const travel = column - size;
      const x = !floating ? undefined : Math.abs(dx) < 5 ? horizontalPosition(options)
        : Math.max(0, Math.min(100, 100 * (e.clientX - left - grabX * size) / travel));
      let y = e.clientY - grabY;
      target = { position: from, x };
      if (direct && Math.abs(dy) < 5) y = origin.top;
      else {
        const block = view.lineBlockAtHeight(y - view.documentTop);
        const line = doc.lineAt(block.from);
        const top = view.documentTop + block.top;
        const lineHeight = view.defaultLineHeight;
        const multiline = floating && block.height > 1.6 * lineHeight && !line.text.includes("![");
        const after = !multiline && y > top + block.height / 2;
        const rows = multiline ? Math.min(MAX_WRAP_ROWS, Math.max(0, Math.round((y - top) / lineHeight))) : 0;
        target = { position: after ? Math.min(line.to + 1, doc.length) : line.from, x, rows };
        y = top + (after ? block.height : rows * lineHeight);
      }
      marker.hidden = false;
      Object.assign(marker.style, { top: y + "px", left: (x === undefined ? origin.left : left + travel * x / 100) + "px",
        width: size + "px" });
      const scroller = view.scrollDOM;
      if (e.clientY < 48 || e.clientY > window.innerHeight - 48) window.scrollBy(0, e.clientY < 48 ? -22 : 22);
      else if (scroller.scrollHeight > scroller.clientHeight) {
        const rect = scroller.getBoundingClientRect();
        if (e.clientY < rect.top + 32) scroller.scrollTop -= 16;
        if (e.clientY > rect.bottom - 32) scroller.scrollTop += 16;
      }
    }
    window.addEventListener("pointermove", preview, listener);
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== event.pointerId) return;
      finish();
      if (target && doc === view.state.doc) move(target);
    }, listener);
    window.addEventListener("pointercancel", finish, listener);
    window.addEventListener("blur", finish, listener);
    window.addEventListener("keydown", e => { if (e.key === "Escape") finish(); }, listener);
  }
}
