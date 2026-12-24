import type { EditorView } from "@codemirror/view";

// Drop between logical lines. Move the original Markdown as one undoable edit.
export function attachImageMove(handle: HTMLButtonElement, view: EditorView, from: number, to: number) {
  function move(position: number) {
    const doc = view.state.doc, line = doc.lineAt(from);
    if (position >= from && position <= to) return;
    let start = from, end = to;
    if (line.from === from && line.to === to) {
      if (end < doc.length) end++;
      else if (start) start--;
    }
    if (position >= start && position <= end) return;
    const prefix = position && doc.sliceString(position - 1, position) !== "\n" ? "\n" : "";
    const suffix = position < doc.length ? "\n" : "";
    const insert = prefix + doc.sliceString(from, to) + suffix;
    const anchor = position - (position > to ? end - start : 0) + prefix.length;
    view.dispatch({ changes: [{ from: start, to: end }, { from: position, insert }],
      selection: { anchor }, scrollIntoView: true, userEvent: "move.image" });
    view.focus();
  }
  handle.addEventListener("keydown", event => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    event.stopPropagation();
    const doc = view.state.doc, n = doc.lineAt(from).number;
    if (event.key === "ArrowUp" && n > 1) move(doc.line(n - 1).from);
    if (event.key === "ArrowDown" && n < doc.lines) move(n + 1 === doc.lines ? doc.length : doc.line(n + 2).from);
  });
  handle.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    event.preventDefault();
    const doc = view.state.doc;
    const marker = document.createElement("div");
    marker.className = "mw-figure-drop";
    marker.hidden = true;
    document.body.append(marker);
    let target: number | null = null;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    function finish() { marker.remove(); controller.abort(); }
    function preview(e: PointerEvent) {
      if (e.pointerId !== event.pointerId) return;
      if (view.state.doc !== doc || !handle.isConnected) return finish();
      const bounds = view.contentDOM.getBoundingClientRect();
      target = null;
      marker.hidden = true;
      if (e.clientX < bounds.left - 20 || e.clientX > bounds.right + 20 ||
          e.clientY < bounds.top - 24 || e.clientY > bounds.bottom + 24) return;
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
      const line = doc.lineAt(pos);
      const top = view.coordsAtPos(line.from, 1), bottom = view.coordsAtPos(line.to, -1);
      if (!top || !bottom || line.number === doc.lineAt(from).number) return;
      const after = e.clientY > (top.top + bottom.bottom) / 2;
      target = after ? Math.min(line.to + 1, doc.length) : line.from;
      marker.hidden = false;
      Object.assign(marker.style, { top: (after ? bottom.bottom : top.top) + "px",
        left: bounds.left + "px", width: bounds.width + "px" });
      const scroller = view.scrollDOM;
      if (e.clientY < 48 || e.clientY > window.innerHeight - 48) window.scrollBy(0, e.clientY < 48 ? -22 : 22);
      else if (scroller.scrollHeight > scroller.clientHeight) {
        const rect = scroller.getBoundingClientRect();
        if (e.clientY < rect.top + 32) scroller.scrollTop -= 16;
        if (e.clientY > rect.bottom - 32) scroller.scrollTop += 16;
      }
    }
    window.addEventListener("pointermove", preview, options);
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== event.pointerId) return;
      finish();
      if (target !== null && doc === view.state.doc && handle.isConnected) move(target);
    }, options);
    window.addEventListener("pointercancel", finish, options);
    window.addEventListener("blur", finish, options);
    window.addEventListener("keydown", e => { if (e.key === "Escape") finish(); }, options);
  });
}
