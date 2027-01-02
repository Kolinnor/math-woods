"use client";

import { history, historyKeymap, insertNewline } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { codeFolding, foldEffect, foldedRanges, syntaxTree, unfoldEffect } from "@codemirror/language";
import { Compartment, EditorState, Facet, Prec, StateEffect, StateField, Transaction } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  gutter,
  keymap,
  lineNumbers,
  placeholder as editorPlaceholder,
  ViewPlugin,
  WidgetType
} from "@codemirror/view";
import katex from "katex";
import { BookOpen, ChevronDown, Clock, FileText, ImageIcon, Link2, Loader2, Orbit, Shapes, UserRound } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type WheelEvent } from "react";
import { createPortal } from "react-dom";
import type { CaptionLinkTarget } from "./CaptionEditor";
import { FieldHelp } from "@/components/FieldHelp";
import { MarkdownInline } from "@/components/MarkdownInline";
import { useMarkdownEditorLabels } from "@/components/markdown/MarkdownEditorLabelsContext";
import { browserUUID } from "@/lib/browser-uuid";
import { ImageSettings, type ImageEdit } from "./ImageSettings";
import { attachImageMove } from "./moveImage";
import { figureCaptionHtml } from "@/lib/figure-caption";
import { imageUploadNetworkError, imageUploadResponseError } from "@/lib/image-upload-errors";
import { jsxGraphFoldRangeAtLine, type JsxGraphFoldRange } from "@/lib/jsxgraph-folding";
import { MATH_WOODS_KATEX_MACROS } from "@/lib/latex-macros";
import { withLatexRenderFallback } from "@/lib/safe-latex-render";
import {
  DEFAULT_LATEX_PREFERENCES,
  type LatexPreferenceValues
} from "@/lib/latex-preferences";
import { latexDeleteChange, type LatexDeleteDirection } from "@/lib/latex-deletion";
import {
  createDisplayMathLineBreakNormalizer,
  skipDisplayMathLineBreakNormalization
} from "@/lib/latex-display-line-transactions";
import {
  latexEditorPreferencesFromApi,
  latexKeyboardShortcut,
  latexShiftEnterShortcut,
  latexTabShortcut,
  latexTextInputShortcut,
  type LatexEditorShortcutResult
} from "@/lib/latex-editor-shortcuts";
import {
  latexPreviewDiagnosticsForRange,
  latexPreviewRenderMode,
  latexPreviewUsesBlockDecoration,
  latexPreviewUsesCenteredLine,
  multilineSelectionOverlapsLatexLines,
  selectionSpansLineBreakInsideLatexRange,
  suppressLatexPreviewAfterLineJoin,
  type LatexPreviewDiagnostic
} from "@/lib/latex-live-preview";
import {
  latexCursorTargetForArrow,
  latexCursorTargetForVerticalArrow,
  type LatexArrowDirection,
  type LatexVerticalArrowDirection
} from "@/lib/latex-navigation";
import { findLatexRanges } from "@/lib/latex-ranges";
import { findLatexSyntaxTokens } from "@/lib/latex-syntax-highlight";
import {
  DEFAULT_MARKDOWN_HEADING_SHORTCUTS,
  markdownHeadingLevelForEvent,
  markdownHeadingLineText,
  type MarkdownHeadingShortcuts
} from "@/lib/markdown-shortcuts";
import {
  figureInset,
  imageSourceUrl,
  isWrapped,
  MAX_WRAP_WIDTH,
  legacyImageInfo,
  pastedFigures,
  type FigureOptions,
  markdownImageSizingFromSrc,
  markdownImageSrcWithWidth,
  normalizeMarkdownImageWidth,
  type MarkdownImageWidth
} from "@/lib/markdown-images";
import { markdownInsertionText, type MarkdownInsertionSpacing } from "@/lib/markdown-insertion";
import {
  findProblemLinkRanges,
  findWikiLinkRanges,
  headingLevel,
  markdownMarkupShouldRemainVisible,
  markdownPreviewClass
} from "@/lib/markdown-preview";
import { findMarkdownQuestionMarkers } from "@/lib/markdown-question-markers";
import { markdownDraftConflictsWithSource, type MarkdownDraft } from "@/lib/markdown-drafts";
import { DEFAULT_MARKDOWN_FOLD_TITLE, markdownFoldBlock } from "@/lib/markdown-folds";
import { overlapsRanges } from "@/lib/markdown-ranges";
import { ensureSlug } from "@/lib/slug";
import { JSXGRAPH_MARKDOWN_TEMPLATE } from "@/lib/jsxgraph";
import { cleanWikiLinkTarget } from "@/lib/wikilinks";
import { EDITOR_LINK_TYPES, editorLinkMarkup, missingEditorLink, parseEditorLink, type EditorLinkSuggestion, type EditorLinkType } from "@/lib/editor-links";
import { wikiLinkDeleteChange } from "@/lib/wiki-link-deletion";
import { clearAcknowledgedEditorDrafts, markEditorDraftSubmission } from "@/lib/editor-draft-receipts";

const DRAFT_PREFIX = "math-woods-markdown-draft";
const DRAFT_SUBMIT_PREFIX = `${DRAFT_PREFIX}:submit`;
const DRAFT_SUBMIT_TTL_MS = 10 * 60 * 1000;
const LINK_MENU_VIEWPORT_MARGIN = 12;
const IMAGE_UPLOAD_ACCEPT = "image/avif,image/jpeg,image/png,image/webp";

function rangeIsFolded(state: EditorState, range: JsxGraphFoldRange) {
  let folded = false;
  foldedRanges(state).between(range.from, range.to, (from, to) => {
    if (from === range.from && to === range.to) folded = true;
  });
  return folded;
}

class JsxGraphFoldMarker extends GutterMarker {
  constructor(
    readonly folded: boolean,
    readonly foldRange: JsxGraphFoldRange
  ) {
    super();
  }

  eq(other: GutterMarker) {
    return other instanceof JsxGraphFoldMarker
      && this.folded === other.folded
      && this.foldRange.from === other.foldRange.from
      && this.foldRange.to === other.foldRange.to;
  }

  toDOM(view: EditorView) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `cm-jsxgraph-fold-button${this.folded ? " is-folded" : ""}`;
    button.setAttribute("aria-label", this.folded ? "Show JSXGraph code" : "Hide JSXGraph code");
    button.title = this.folded ? "Show JSXGraph code" : "Hide JSXGraph code";
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      view.dispatch({ effects: (this.folded ? unfoldEffect : foldEffect).of(this.foldRange) });
      view.focus();
    });
    return button;
  }
}

const jsxGraphFoldGutter = [
  codeFolding({ placeholderText: "..." }),
  gutter({
    class: "cm-jsxgraph-fold-gutter",
    lineMarker(view, line) {
      const range = jsxGraphFoldRangeAtLine(view.state, line.from);
      return range ? new JsxGraphFoldMarker(rangeIsFolded(view.state, range), range) : null;
    },
    lineMarkerChange(update) {
      return update.docChanged || foldedRanges(update.startState) !== foldedRanges(update.state);
    }
  })
];

type LatexWidgetLayoutDiagnostic = {
  code: "inline-display-widget-measured-wide" | "inline-display-widget-style-drift";
  severity: "warning";
  message: string;
  from: number;
  to: number;
  formula: string;
  line: LatexPreviewDiagnostic["line"];
  layout: LatexPreviewDiagnostic["layout"];
  measured: {
    widgetWidth: number;
    lineWidth: number;
    display: string;
    width: string;
    katexDisplay: string | null;
    katexWidth: string | null;
  };
};

type MathWoodsEditorDiagnostics = {
  latexPreviews: LatexPreviewDiagnostic[];
  latexLayoutWarnings: LatexWidgetLayoutDiagnostic[];
};

declare global {
  interface Window {
    __mathWoodsEditorDiagnostics?: MathWoodsEditorDiagnostics;
  }
}

type LinkMenuState = {
  x: number;
  y: number;
  from: number;
  to: number;
  caption?: CaptionLinkTarget;
};

// A modal dialog makes elements outside it inert. Mount the same picker in
// the image dialog, outside its form, when editing a caption.
function LinkMenuLayer({ caption, children }: { caption?: CaptionLinkTarget; children: React.ReactNode }) {
  const dialog = caption?.input.closest("dialog");
  return dialog ? createPortal(children, dialog) : children;
}

type LinkMenuPosition = {
  left: number;
  top: number;
};

type MarkdownImageToolbarIcon = "copy" | "edit" | "delete" | "settings" | "move";

const SVG_NS = "http://www.w3.org/2000/svg";
const MARKDOWN_IMAGE_TOOLBAR_ICONS: Record<
  MarkdownImageToolbarIcon,
  Array<["path" | "line" | "rect", Record<string, string>]>
> = {
  settings: [["path", { d: "M4 5h16M4 12h16M4 19h16M8 2v6m8 1v6m-7 1v6" }]],
  move: [["path", { d: "M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4" }]],
  copy: [
    ["rect", { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2" }],
    ["path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" }]
  ],
  edit: [
    [
      "path",
      {
        d: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"
      }
    ],
    ["path", { d: "m15 5 4 4" }]
  ],
  delete: [
    ["path", { d: "M3 6h18" }],
    ["path", { d: "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" }],
    ["path", { d: "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" }],
    ["line", { x1: "10", x2: "10", y1: "11", y2: "17" }],
    ["line", { x1: "14", x2: "14", y1: "11", y2: "17" }]
  ]
};

function appendToolbarIcon(button: HTMLButtonElement, icon: MarkdownImageToolbarIcon, label: string) {
  button.className = "cm-md-image-icon-button";
  button.title = label;
  button.setAttribute("aria-label", label);

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "15");
  svg.setAttribute("height", "15");
  svg.setAttribute("aria-hidden", "true");

  for (const [tagName, attributes] of MARKDOWN_IMAGE_TOOLBAR_ICONS[icon]) {
    const child = document.createElementNS(SVG_NS, tagName);
    for (const [name, value] of Object.entries(attributes)) {
      child.setAttribute(name, value);
    }
    svg.appendChild(child);
  }

  button.appendChild(svg);
}

type ChapterOption = { target: string; label: string; page: number };
type LinkTargetType = "all" | "chapter" | "page" | "external" | EditorLinkType;
type LinkSuggestion = EditorLinkSuggestion;

type ImageUploadResponse = {
  ok: boolean;
  error?: string;
  image?: {
    key: string;
    publicUrl: string;
  };
};

type MarkdownEditorProps = {
  name: string;
  articlePages?: { current: number; names: string[]; chapters: () => ChapterOption[] };
  initialValue?: string;
  onValueChange?: (value: string) => void;
  minHeight?: string;
  lineNumbers?: boolean;
  mode?: "document" | "prose" | "title";
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  ariaLabel?: string;
  draftKey?: string;
  localDrafts?: boolean;
  resetSignal?: string | number | null;
  confirmDraftSave?: boolean;
  imageUploadEnabled?: boolean;
  sourceUpdatedAt?: number | null;
  characterGuide?: {
    target: number;
    label: string;
    overflowMessage: string;
    revealAt?: number;
  };
};

type MarkdownDraftSubmit = {
  signal: string;
  submittedAt: number;
};

function readMarkdownDraft(key: string): MarkdownDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MarkdownDraft>;
    if (typeof parsed.value !== "string" || typeof parsed.updatedAt !== "number") return null;
    return {
      value: parsed.value,
      updatedAt: parsed.updatedAt,
      ...(typeof parsed.baseValue === "string" ? { baseValue: parsed.baseValue } : {})
    };
  } catch {
    return null;
  }
}

function writeMarkdownDraft(key: string, value: string, baseValue: string) {
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        value,
        updatedAt: Date.now(),
        baseValue
      } satisfies MarkdownDraft)
    );
  } catch {
    // Drafts are a convenience layer; editing must continue if storage is unavailable.
  }
}

function removeMarkdownDraft(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

function markdownDraftSubmitKey(key: string) {
  return `${DRAFT_SUBMIT_PREFIX}:${key}`;
}

function resetSignalValue(resetSignal: MarkdownEditorProps["resetSignal"]) {
  if (resetSignal === null || resetSignal === undefined) return null;
  return String(resetSignal);
}

function readDraftSubmit(key: string): MarkdownDraftSubmit | null {
  try {
    const raw = window.localStorage.getItem(markdownDraftSubmitKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MarkdownDraftSubmit>;
    if (typeof parsed.signal !== "string" || typeof parsed.submittedAt !== "number") return null;
    return { signal: parsed.signal, submittedAt: parsed.submittedAt };
  } catch {
    return null;
  }
}

function writeDraftSubmit(key: string, resetSignal: string) {
  try {
    window.localStorage.setItem(
      markdownDraftSubmitKey(key),
      JSON.stringify({
        signal: resetSignal,
        submittedAt: Date.now()
      } satisfies MarkdownDraftSubmit)
    );
  } catch {
    // Draft submit markers are best-effort; editing must continue if storage is unavailable.
  }
}

function removeDraftSubmit(key: string) {
  try {
    window.localStorage.removeItem(markdownDraftSubmitKey(key));
  } catch {
    // Ignore storage errors.
  }
}

function freshDraftSubmitForSignal(key: string, resetSignal: string) {
  const submit = readDraftSubmit(key);
  if (!submit) return false;
  const fresh = Date.now() - submit.submittedAt <= DRAFT_SUBMIT_TTL_MS;
  if (!fresh) {
    removeDraftSubmit(key);
    return false;
  }
  return submit.signal === resetSignal;
}

function formatDraftTime(timestamp: number) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(timestamp));
}

function nearestLinkMenuScroller(target: EventTarget | null, menu: HTMLElement) {
  let element = target instanceof HTMLElement ? target : null;

  while (element && menu.contains(element)) {
    const style = window.getComputedStyle(element);
    const canScrollY = /(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight;
    const canScrollX = /(auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth;

    if (canScrollY || canScrollX) return element;
    if (element === menu) break;
    element = element.parentElement;
  }

  return menu;
}

function clampLinkMenuPosition(anchorX: number, anchorY: number, menu: HTMLElement): LinkMenuPosition {
  const viewport = window.visualViewport;
  const viewportLeft = viewport?.offsetLeft ?? 0;
  const viewportTop = viewport?.offsetTop ?? 0;
  const viewportWidth = viewport?.width ?? window.innerWidth;
  const viewportHeight = viewport?.height ?? window.innerHeight;
  const rect = menu.getBoundingClientRect();
  const minLeft = viewportLeft + LINK_MENU_VIEWPORT_MARGIN;
  const minTop = viewportTop + LINK_MENU_VIEWPORT_MARGIN;
  const maxLeft = Math.max(minLeft, viewportLeft + viewportWidth - rect.width - LINK_MENU_VIEWPORT_MARGIN);
  const maxTop = Math.max(minTop, viewportTop + viewportHeight - rect.height - LINK_MENU_VIEWPORT_MARGIN);

  return {
    left: Math.min(Math.max(anchorX, minLeft), maxLeft),
    top: Math.min(Math.max(anchorY, minTop), maxTop)
  };
}

class LatexWidget extends WidgetType {
  constructor(
    readonly formula: string,
    readonly source: string,
    readonly renderDisplayMode: boolean,
    readonly useBlockLayout: boolean,
    readonly visualBlockLayout: boolean,
    readonly from: number,
    readonly editOffset: number,
    readonly diagnosticSignature: string,
    readonly diagnostics: LatexPreviewDiagnostic[]
  ) {
    super();
  }

  eq(other: LatexWidget) {
    return (
      other.formula === this.formula &&
      other.source === this.source &&
      other.renderDisplayMode === this.renderDisplayMode &&
      other.useBlockLayout === this.useBlockLayout &&
      other.visualBlockLayout === this.visualBlockLayout &&
      other.from === this.from &&
      other.editOffset === this.editOffset &&
      other.diagnosticSignature === this.diagnosticSignature
    );
  }

  toDOM(view: EditorView) {
    const element = document.createElement(this.useBlockLayout ? "div" : "span");
    element.className = this.renderDisplayMode
      ? `cm-latex-preview cm-latex-display${this.visualBlockLayout ? "" : " cm-latex-display-inline"}`
      : "cm-latex-preview cm-latex-inline";
    element.dataset.latexFrom = String(this.from);
    element.dataset.latexLayout = this.visualBlockLayout ? "visual-block-display" : this.renderDisplayMode ? "inline-display" : "inline";
    element.title = "Click to edit";
    element.setAttribute("aria-label", `LaTeX: ${this.formula}`);
    const rendered = withLatexRenderFallback(
      () => {
        katex.render(this.formula, element, {
          displayMode: this.renderDisplayMode,
          macros: MATH_WOODS_KATEX_MACROS,
          throwOnError: false
        });
        return true;
      },
      () => false
    );
    if (rendered) {
      scheduleLatexWidgetLayoutDiagnostics(element, this.diagnostics);
    } else {
      element.replaceChildren(document.createTextNode(this.source));
      element.classList.add("cm-latex-preview-error");
      element.dataset.latexError = "true";
      element.title = "Invalid LaTeX. Click to edit.";
    }
    element.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      view.focus();
      view.dispatch({
        selection: { anchor: this.from + this.editOffset },
        effects: setPreviewFocus.of(true),
        annotations: previewOnly,
        scrollIntoView: true
      });
    });
    return element;
  }

  ignoreEvent() {
    return true;
  }
}

class WikiLinkWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly from: number
  ) {
    super();
  }

  eq(other: WikiLinkWidget) {
    return other.label === this.label && other.from === this.from;
  }

  toDOM(view: EditorView) {
    const element = document.createElement("span");
    element.className = "cm-md-wikilink";
    element.textContent = this.label;
    element.title = "Click to edit";
    element.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      view.focus();
      view.dispatch({
        selection: { anchor: this.from + 2 },
        effects: setPreviewFocus.of(true),
        annotations: previewOnly,
        scrollIntoView: true
      });
    });
    return element;
  }

  ignoreEvent() {
    return true;
  }
}

const imageSettings = Facet.define<(edit: ImageEdit) => void>();
type ImageClipboardLabels = { copy: string; copied: string; failed: string };
const imageClipboardLabels = Facet.define<ImageClipboardLabels, ImageClipboardLabels>({
  combine: values => values[0] ?? { copy: "Copy image", copied: "Image copied", failed: "Could not copy image" }
});

class MarkdownImageWidget extends WidgetType {
  constructor(
    readonly alt: string,
    readonly src: string,
    readonly width: MarkdownImageWidth,
    readonly bordered: boolean,
    readonly markdown: string,
    readonly options: FigureOptions,
    readonly figureNumber: number | null,
    readonly from: number,
    readonly to: number
  ) {
    super();
  }

  eq(other: MarkdownImageWidget) {
    return other.markdown === this.markdown && other.from === this.from && other.to === this.to
      && other.figureNumber === this.figureNumber;
  }

  private imageMarkup(width: number, options: FigureOptions, bordered = this.bordered,
    alt = this.alt, removeLegacy = false) {
    const url = markdownImageSrcWithWidth(this.src, width, bordered, options);
    const suffix = removeLegacy ? ")" : parseMarkdownImage(this.markdown)!.suffix;
    return "![" + alt + "](" + url + suffix;
  }

  private replaceImage(view: EditorView, width: MarkdownImageWidth, bordered = this.bordered,
    options = this.options, alt = this.alt, removeLegacy = false) {
    if (!view.dom.isConnected || view.state.doc.sliceString(this.from, this.to) !== this.markdown) return false;
    view.dispatch({
      changes: {
        from: this.from,
        to: this.to,
        insert: this.imageMarkup(width, options, bordered, alt, removeLegacy)
      },
      selection: { anchor: this.from },
      scrollIntoView: true
    });
    view.focus();
    return true;
  }

  private configure(view: EditorView) {
    const { title } = parseMarkdownImage(this.markdown)!;
    const legacy = legacyImageInfo(title);
    const inherited = title.split(" | ").length === 3;
    const fields = inherited ? { credit: legacy.credit, license: legacy.license, source: legacy.source } : {};
    view.state.facet(imageSettings)[0]?.({
      alt: this.alt, width: this.width, options: { ...fields, ...this.options },
      apply: (options, width, alt) => this.replaceImage(view, width, this.bordered, options,
        alt === this.alt ? alt : alt.replace(/[\[\]\\\r\n]/g, ""), inherited)
    });
  }

  private deleteImage(view: EditorView) {
    view.dispatch({
      changes: { from: this.from, to: this.to },
      selection: { anchor: this.from },
      scrollIntoView: true
    });
    view.focus();
  }

  private editSource(view: EditorView) {
    view.focus();
    view.dispatch({
      selection: { anchor: this.from + 2 },
      effects: setPreviewFocus.of(true),
      annotations: previewOnly,
      scrollIntoView: true
    });
  }

  private setWidth(element: HTMLElement, width: number) {
    element.style.width = width + "%";
    element.style.setProperty("--mw-inset", figureInset(this.options, width) + "%");
  }

  private resizeWidth(width: number) {
    return Math.min(normalizeMarkdownImageWidth(width), isWrapped(this.options) ? MAX_WRAP_WIDTH : 100);
  }

  private startResize(
    view: EditorView,
    element: HTMLElement,
    widthLabel: HTMLElement,
    event: PointerEvent,
    horizontalDirection: -1 | 1
  ) {
    event.preventDefault();
    event.stopPropagation();

    const parent = element.parentElement;
    const parentWidth = parent?.getBoundingClientRect().width ?? 0;
    if (parentWidth <= 0) return;

    const startX = event.clientX;
    const startWidth = element.querySelector(".cm-md-image-body")!.getBoundingClientRect().width;
    let nextWidth = this.width;
    const handle = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    handle?.setPointerCapture?.(event.pointerId);
    element.classList.add("cm-md-image-resizing");

    const updateWidth = (clientX: number) => {
      const delta = (clientX - startX) * horizontalDirection;
      const nextPixels = startWidth + delta;
      nextWidth = this.resizeWidth((nextPixels / parentWidth) * 100);
      this.setWidth(element, nextWidth);
      widthLabel.textContent = `${nextWidth}%`;
    };

    const stopResize = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      element.classList.remove("cm-md-image-resizing");
      handle?.releasePointerCapture?.(event.pointerId);
      this.replaceImage(view, nextWidth);
    };

    const cancelResize = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      element.classList.remove("cm-md-image-resizing");
      this.setWidth(element, this.width);
      widthLabel.textContent = `${this.width}%`;
      handle?.releasePointerCapture?.(event.pointerId);
      view.focus();
    };

    function handlePointerMove(moveEvent: PointerEvent) {
      moveEvent.preventDefault();
      updateWidth(moveEvent.clientX);
    }

    function handlePointerUp(upEvent: PointerEvent) {
      upEvent.preventDefault();
      updateWidth(upEvent.clientX);
      stopResize();
    }

    function handlePointerCancel(cancelEvent: PointerEvent) {
      cancelEvent.preventDefault();
      cancelResize();
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
    view.focus();
  }

  toDOM(view: EditorView) {
    const element = document.createElement("span");
    const body = document.createElement("figure");
    body.className = "cm-md-image-body";
    element.appendChild(body);
    element.className = `cm-md-image${this.bordered ? " has-border" : ""}`;
    const fr = document.documentElement.lang === "fr";
    element.dataset.placement = this.options.placement ?? "center";
    const line = view.state.doc.lineAt(this.from);
    if (line.from === this.from && line.to === this.to) element.dataset.alone = "";
    const settingsLabel = fr ? "Réglages de l’image" : "Image settings";
    element.title = settingsLabel;
    this.setWidth(element, this.width);
    if (this.options.rows) element.style.setProperty("--mw-rows", String(this.options.rows));

    const image = document.createElement("img");
    image.src = this.src;
    image.alt = this.alt;
    image.loading = "lazy";
    image.decoding = "async";
    image.draggable = false;
    image.addEventListener("load", () => {
      // WebKit can cache a float's shape at the height of the lazy placeholder.
      // Only enable the contour once the image has its intrinsic dimensions.
      element.dataset.loaded = "";
      view.requestMeasure();
    });
    body.appendChild(image);

    const visibleCaption = this.options.hideCaption ? "" : this.options.caption;
    if (visibleCaption || this.figureNumber) {
      const caption = document.createElement("figcaption");
      if (visibleCaption) caption.innerHTML = figureCaptionHtml(visibleCaption);
      if (this.figureNumber) {
        const label = document.createElement("strong");
        label.textContent = "Figure " + this.figureNumber;
        caption.prepend(label, visibleCaption ? " · " : "");
      }
      // A caption preview must not navigate away from an unsaved draft.
      caption.addEventListener("click", event => event.preventDefault());
      body.appendChild(caption);
    }

    const toolbar = document.createElement("div");
    toolbar.className = "cm-md-image-toolbar";
    const settings = document.createElement("button");
    settings.type = "button";
    appendToolbarIcon(settings, "settings", settingsLabel);
    settings.addEventListener("click", () => this.configure(view));
    const move = document.createElement("button");
    move.type = "button";
    appendToolbarIcon(move, "move", fr ? "Déplacer l’image (glisser ou utiliser les quatre flèches)"
      : "Move image (drag or use the four arrow keys)");
    move.classList.add("cm-md-image-move");
    attachImageMove(view, element, image, move, this, (width, options) => this.imageMarkup(width, options),
      () => this.configure(view));
    toolbar.append(settings, move);

    const copyButton = document.createElement("button");
    copyButton.type = "button";
    const copyLabels = view.state.facet(imageClipboardLabels);
    appendToolbarIcon(copyButton, "copy", copyLabels.copy);
    const copyStatus = document.createElement("span");
    copyStatus.className = "text-xs";
    copyStatus.setAttribute("role", "status");
    copyButton.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    copyButton.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      // Copy the authored image, including its caption, width, border and title.
      // Pasting this ordinary Markdown reuses the image without another upload.
      const source = view.state.doc.sliceString(this.from, this.to);
      view.focus();
      copyButton.disabled = true;
      copyStatus.textContent = "";
      try {
        if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
        await navigator.clipboard.writeText(source);
        copyStatus.textContent = copyLabels.copied;
      } catch {
        copyStatus.textContent = copyLabels.failed;
      } finally {
        copyButton.disabled = false;
      }
    });
    toolbar.append(copyButton, copyStatus);

    const editButton = document.createElement("button");
    editButton.type = "button";
    appendToolbarIcon(editButton, "edit", fr ? "Modifier la source Markdown" : "Edit Markdown source");
    editButton.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    editButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.editSource(view);
    });
    toolbar.appendChild(editButton);

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    appendToolbarIcon(deleteButton, "delete", fr ? "Supprimer l’image" : "Delete image");
    deleteButton.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    deleteButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.deleteImage(view);
    });
    toolbar.appendChild(deleteButton);

    const borderLabel = document.createElement("label");
    borderLabel.className = "cm-md-image-border-toggle";
    borderLabel.title = fr ? "Afficher une bordure" : "Show a border around this image";
    const borderCheckbox = document.createElement("input");
    borderCheckbox.type = "checkbox";
    borderCheckbox.checked = this.bordered;
    borderCheckbox.addEventListener("mousedown", (event) => {
      event.stopPropagation();
    });
    borderCheckbox.addEventListener("change", (event) => {
      event.stopPropagation();
      this.replaceImage(view, this.width, borderCheckbox.checked);
    });
    borderLabel.append(borderCheckbox, fr ? "Bordure" : "Border");
    toolbar.appendChild(borderLabel);

    const widthLabel = document.createElement("span");
    widthLabel.className = "cm-md-image-width";
    widthLabel.textContent = `${this.width}%`;
    widthLabel.title = fr ? "Faites glisser un coin pour redimensionner" : "Drag an image corner to resize";
    toolbar.appendChild(widthLabel);
    body.appendChild(toolbar);

    const resizeHandles: Array<[string, -1 | 1]> = [
      ["top-left", -1],
      ["top-right", 1],
      ["bottom-left", -1],
      ["bottom-right", 1]
    ];
    for (const [position, direction] of resizeHandles) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = `cm-md-image-resize-handle cm-md-image-resize-${position}`;
      handle.title = widthLabel.title;
      handle.setAttribute("aria-label", fr ? "Redimensionner l’image" : "Resize image");
      handle.addEventListener("keydown", event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        event.stopPropagation();
        this.replaceImage(view, this.resizeWidth(this.width + (event.key === "ArrowRight" ? 5 : -5)));
      });
      handle.addEventListener("pointerdown", (event) => {
        this.startResize(view, element, widthLabel, event, direction);
      });
      handle.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      body.appendChild(handle);
    }

    element.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      view.focus();
      view.dispatch({
        effects: setPreviewFocus.of(true),
        annotations: previewOnly
      });
    });
    return element;
  }

  ignoreEvent() {
    return true;
  }
}

class MarkdownListMarkWidget extends WidgetType {
  constructor(
    readonly marker: string,
    readonly from: number
  ) {
    super();
  }

  eq(other: MarkdownListMarkWidget) {
    return other.marker === this.marker && other.from === this.from;
  }

  toDOM(view: EditorView) {
    const element = document.createElement("span");
    element.className = "cm-md-list-mark";
    element.textContent = /^[*+-]$/.test(this.marker) ? "\u2022" : this.marker;
    element.title = "Click to edit list marker";
    element.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      view.focus();
      view.dispatch({
        selection: { anchor: this.from + this.marker.length },
        effects: setPreviewFocus.of(true),
        annotations: previewOnly,
        scrollIntoView: true
      });
    });
    return element;
  }

  ignoreEvent() {
    return true;
  }
}

function selectionOverlapsRange(state: EditorState, from: number, to: number) {
  if (!state.field(previewFocusField)) return false;

  return state.selection.ranges.some((range) => {
    if (range.empty) return range.from > from && range.from < to;
    return Math.max(range.from, from) < Math.min(range.to, to);
  });
}

function latexOpeningDelimiterLength(text: string, position: number) {
  return text.startsWith("$$", position) || text.startsWith("\\(", position) || text.startsWith("\\[", position) ? 2 : 1;
}

function deletePreviewBoundaryCharacter(view: EditorView, direction: LatexDeleteDirection) {
  const selection = view.state.selection.main;
  if (!selection.empty) return false;

  const text = view.state.doc.toString();
  const change =
    wikiLinkDeleteChange(text, selection.from, direction) ?? latexDeleteChange(text, selection.from, direction);
  if (!change) return false;

  view.dispatch({
    changes: { from: change.from, to: change.to },
    selection: { anchor: change.anchor },
    effects: setPreviewFocus.of(true),
    scrollIntoView: true
  });
  return true;
}

function enterLatexWithArrow(view: EditorView, direction: LatexArrowDirection) {
  const selection = view.state.selection.main;
  if (!selection.empty) return false;

  const target = latexCursorTargetForArrow(view.state.doc.toString(), selection.from, direction);
  if (target === null) return false;

  view.dispatch({
    selection: { anchor: target },
    effects: setPreviewFocus.of(true),
    annotations: previewOnly,
    scrollIntoView: true
  });
  return true;
}

function enterLatexWithVerticalArrow(view: EditorView, direction: LatexVerticalArrowDirection) {
  const selection = view.state.selection.main;
  if (!selection.empty) return false;

  const target = latexCursorTargetForVerticalArrow(view.state.doc.toString(), selection.from, direction);
  if (target === null) return false;

  view.dispatch({
    selection: { anchor: target },
    effects: setPreviewFocus.of(true),
    annotations: previewOnly,
    scrollIntoView: true
  });
  return true;
}

function setMarkdownHeadingLevel(view: EditorView, level: number) {
  const changes: Array<{ from: number; to: number; insert: string }> = [];
  const seenLines = new Set<number>();

  for (const range of view.state.selection.ranges) {
    const from = Math.min(range.from, range.to);
    const to = range.empty ? from : Math.max(from, Math.max(range.from, range.to) - 1);
    const startLine = view.state.doc.lineAt(from);
    const endLine = view.state.doc.lineAt(to);

    for (let lineNumber = startLine.number; lineNumber <= endLine.number; lineNumber += 1) {
      if (seenLines.has(lineNumber)) continue;
      seenLines.add(lineNumber);

      const line = view.state.doc.line(lineNumber);
      const nextText = markdownHeadingLineText(line.text, level);
      if (nextText !== line.text) {
        changes.push({ from: line.from, to: line.to, insert: nextText });
      }
    }
  }

  if (changes.length) {
    view.dispatch({
      changes,
      effects: setPreviewFocus.of(true),
      scrollIntoView: true
    });
  }

  return true;
}

function markdownShortcutExtension(shortcuts: MarkdownHeadingShortcuts) {
  return EditorView.domEventHandlers({
    keydown(event, view) {
      if (event.isComposing || view.compositionStarted) return false;

      const level = markdownHeadingLevelForEvent(event, shortcuts);
      if (level === null) return false;

      event.preventDefault();
      return setMarkdownHeadingLevel(view, level);
    }
  });
}

function dispatchLatexShortcutResult(view: EditorView, result: LatexEditorShortcutResult) {
  view.dispatch({
    changes: result.changes,
    selection: typeof result.anchor === "number" ? { anchor: result.anchor } : undefined,
    effects: setPreviewFocus.of(true),
    annotations: result.skipDisplayMathLineBreakNormalization
      ? skipDisplayMathLineBreakNormalization.of(true)
      : undefined,
    scrollIntoView: true
  });
}

function canInsertLineBreak(event: KeyboardEvent, view: EditorView) {
  return event.key === "Enter" && !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey
    && !event.isComposing && event.keyCode !== 229 && !view.compositionStarted && !view.state.readOnly;
}

// Android may replay Enter without Shift. Handle the opt-in LaTeX shortcut
// on the original keypress, leaving all other input to CodeMirror.
function latexLineBreakShortcut(preferences: LatexPreferenceValues) {
  return ViewPlugin.define(view => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.target !== view.contentDOM || !event.shiftKey || !canInsertLineBreak(event, view)) return;
      const selection = view.state.selection.main;
      if (!selection.empty) return;
      const result = latexShiftEnterShortcut(view.state.doc.toString(), selection.from, preferences);
      if (!result) return;

      event.preventDefault();
      dispatchLatexShortcutResult(view, result);
    }
    view.contentDOM.addEventListener("keydown", onKeyDown, true);
    return { destroy: () => view.contentDOM.removeEventListener("keydown", onKeyDown, true) };
  });
}

function latexShortcutExtension(preferences: LatexPreferenceValues, titleMode: boolean) {
  return [
    !titleMode && preferences.shiftEnterLineBreaks ? latexLineBreakShortcut(preferences) : [],
    EditorView.inputHandler.of((view, from, to, text) => {
      const result = latexTextInputShortcut(view.state.doc.toString(), from, to, text, preferences, view.compositionStarted);
      if (!result) return false;

      dispatchLatexShortcutResult(view, result);
      return true;
    }),
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (event.isComposing || view.compositionStarted) return false;

        const selection = view.state.selection.main;
        const source = view.state.doc.toString();

        if (event.key === "Tab") {
          const result = selection.empty ? latexTabShortcut(source, selection.from, preferences) : null;
          if (!result) return false;

          event.preventDefault();
          dispatchLatexShortcutResult(view, result);
          return true;
        }

        const result = latexKeyboardShortcut(source, selection.from, selection.to, event, preferences);
        if (!result) return false;

        event.preventDefault();
        dispatchLatexShortcutResult(view, result);
        return true;
      }
    })
  ];
}

// WebKit can insert two breaks at the end of a nonempty line. Let Markdown
// and LaTeX handle their shortcuts first, then insert exactly one break.
const plainLineBreak = Prec.lowest(EditorView.domEventHandlers({
  keydown(event, view) {
    return canInsertLineBreak(event, view) && insertNewline(view);
  }
}));

function markdownShortcutsFromApi(data: unknown): MarkdownHeadingShortcuts {
  if (!data || typeof data !== "object") return DEFAULT_MARKDOWN_HEADING_SHORTCUTS;
  const raw = data as Partial<Record<keyof MarkdownHeadingShortcuts, unknown>>;

  return {
    markdownHeadingShortcuts:
      typeof raw.markdownHeadingShortcuts === "boolean"
        ? raw.markdownHeadingShortcuts
        : DEFAULT_MARKDOWN_HEADING_SHORTCUTS.markdownHeadingShortcuts,
    markdownHeading1Shortcut:
      typeof raw.markdownHeading1Shortcut === "string" ? raw.markdownHeading1Shortcut : DEFAULT_MARKDOWN_HEADING_SHORTCUTS.markdownHeading1Shortcut,
    markdownHeading2Shortcut:
      typeof raw.markdownHeading2Shortcut === "string" ? raw.markdownHeading2Shortcut : DEFAULT_MARKDOWN_HEADING_SHORTCUTS.markdownHeading2Shortcut,
    markdownHeading3Shortcut:
      typeof raw.markdownHeading3Shortcut === "string" ? raw.markdownHeading3Shortcut : DEFAULT_MARKDOWN_HEADING_SHORTCUTS.markdownHeading3Shortcut,
    markdownHeading4Shortcut:
      typeof raw.markdownHeading4Shortcut === "string" ? raw.markdownHeading4Shortcut : DEFAULT_MARKDOWN_HEADING_SHORTCUTS.markdownHeading4Shortcut,
    markdownHeading5Shortcut:
      typeof raw.markdownHeading5Shortcut === "string" ? raw.markdownHeading5Shortcut : DEFAULT_MARKDOWN_HEADING_SHORTCUTS.markdownHeading5Shortcut,
    markdownHeading6Shortcut:
      typeof raw.markdownHeading6Shortcut === "string" ? raw.markdownHeading6Shortcut : DEFAULT_MARKDOWN_HEADING_SHORTCUTS.markdownHeading6Shortcut
  };
}

function imageAltText(filename: string, selectedText: string) {
  const selected = selectedText.replace(/\s+/g, " ").trim();
  if (selected && selected.length <= 120) return selected.replace(/[\[\]]/g, "");

  const fallback = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (fallback || "Uploaded image").replace(/[\[\]]/g, "");
}

function markdownImage(url: string, alt: string) {
  return `![${alt}](${url})`;
}

function parseMarkdownImage(markdown: string) {
  const match = markdown.match(/^!\[([^\]\n]*)\]\((\S+?)((?:\s+(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'))?\))$/);
  if (!match) return null;
  if (!/^https?:\/\//i.test(match[2])) return null;
  const sizing = markdownImageSizingFromSrc(match[2]);
  return {
    alt: match[1], suffix: match[3], title: match[4] ?? match[5] ?? "",
    markdown, options: sizing.figure ?? {},
    src: sizing.src,
    width: sizing.width,
    bordered: sizing.bordered
  };
}

function blockInsertText(
  view: EditorView,
  markdown: string,
  spacing: MarkdownInsertionSpacing = "paragraph"
) {
  const selection = view.state.selection.main;
  const line = view.state.doc.lineAt(selection.from);
  const before = view.state.doc.sliceString(line.from, selection.from);
  const after = view.state.doc.sliceString(selection.to, line.to);

  return {
    from: selection.from,
    to: selection.to,
    insert: markdownInsertionText({ before, after, markdown, spacing })
  };
}

function clipboardImageFile(data: DataTransfer | null) {
  if (!data) return null;

  for (const item of Array.from(data.items)) {
    if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
    const file = item.getAsFile();
    if (file) return file;
  }

  for (const file of Array.from(data.files)) {
    if (file.type.startsWith("image/")) return file;
  }

  return null;
}

const setPreviewFocus = StateEffect.define<boolean>();
const displayMathLineBreakNormalizer = createDisplayMathLineBreakNormalizer(setPreviewFocus);
const previewOnly = Transaction.addToHistory.of(false);
const previewFocusField = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setPreviewFocus)) return effect.value;
    }
    return value;
  }
});

const pendingPreviewFocus = new WeakMap<EditorView, boolean>();

function schedulePreviewFocus(view: EditorView, focused: boolean) {
  pendingPreviewFocus.set(view, focused);
  queueMicrotask(() => {
    if (pendingPreviewFocus.get(view) !== focused) return;
    pendingPreviewFocus.delete(view);
    if (!view.dom.isConnected || view.state.field(previewFocusField) === focused) return;

    view.dispatch({
      effects: setPreviewFocus.of(focused),
      annotations: previewOnly
    });
  });
}

const latexDiagnosticWarningKeys = new Set<string>();

function editorDiagnosticsEnabled() {
  return process.env.NODE_ENV !== "production";
}

function editorDiagnosticsStore() {
  if (!editorDiagnosticsEnabled() || typeof window === "undefined") return null;

  window.__mathWoodsEditorDiagnostics ??= {
    latexPreviews: [],
    latexLayoutWarnings: []
  };
  return window.__mathWoodsEditorDiagnostics;
}

function keepLatest<T>(items: T[], limit: number) {
  if (items.length > limit) items.splice(0, items.length - limit);
}

function latexDiagnosticSignature(diagnostics: LatexPreviewDiagnostic[]) {
  return diagnostics
    .map((diagnostic) => `${diagnostic.code}:${diagnostic.from}:${diagnostic.to}:${diagnostic.layout.kind}:${diagnostic.line.text}`)
    .join("|");
}

function reportLatexPreviewDiagnostics(diagnostics: LatexPreviewDiagnostic[]) {
  if (diagnostics.length === 0) return;

  const store = editorDiagnosticsStore();
  if (!store) return;

  store.latexPreviews.push(...diagnostics);
  keepLatest(store.latexPreviews, 200);

  for (const diagnostic of diagnostics) {
    if (diagnostic.severity === "info") continue;

    const key = latexDiagnosticSignature([diagnostic]);
    if (latexDiagnosticWarningKeys.has(key)) continue;
    latexDiagnosticWarningKeys.add(key);

    const log = diagnostic.severity === "error" ? console.error : console.warn;
    log("[Math Woods editor] LaTeX preview diagnostic", diagnostic);
  }
}

function reportLatexLayoutWarning(warning: LatexWidgetLayoutDiagnostic) {
  const store = editorDiagnosticsStore();
  if (!store) return;

  store.latexLayoutWarnings.push(warning);
  keepLatest(store.latexLayoutWarnings, 100);

  const key = `${warning.code}:${warning.from}:${warning.to}:${warning.measured.widgetWidth}:${warning.measured.lineWidth}:${warning.layout.kind}`;
  if (latexDiagnosticWarningKeys.has(key)) return;
  latexDiagnosticWarningKeys.add(key);
  console.warn("[Math Woods editor] LaTeX layout warning", warning);
}

function scheduleLatexWidgetLayoutDiagnostics(element: HTMLElement, diagnostics: LatexPreviewDiagnostic[]) {
  if (!editorDiagnosticsEnabled() || typeof window === "undefined") return;

  const inlineDisplayDiagnostic = diagnostics.find(
    (diagnostic) => diagnostic.code === "display-math-inline-display-fallback"
  );
  if (!inlineDisplayDiagnostic) return;

  window.requestAnimationFrame(() => {
    const lineElement = element.closest(".cm-line") as HTMLElement | null;
    if (!lineElement || !element.isConnected) return;

    const rect = element.getBoundingClientRect();
    const lineRect = lineElement.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    const katexDisplay = element.querySelector(".katex-display") as HTMLElement | null;
    const katexStyle = katexDisplay ? window.getComputedStyle(katexDisplay) : null;
    const measured = {
      widgetWidth: rect.width,
      lineWidth: lineRect.width,
      display: style.display,
      width: style.width,
      katexDisplay: katexStyle?.display ?? null,
      katexWidth: katexStyle?.width ?? null
    };
    const hasTextAround = inlineDisplayDiagnostic.line.before.trim() !== "" || inlineDisplayDiagnostic.line.after.trim() !== "";

    if (style.display !== "inline-block" || katexStyle?.display !== "inline-block") {
      reportLatexLayoutWarning({
        code: "inline-display-widget-style-drift",
        severity: "warning",
        message: "A mixed-line display math widget no longer has the shrink-to-fit inline display CSS expected by the editor.",
        from: inlineDisplayDiagnostic.from,
        to: inlineDisplayDiagnostic.to,
        formula: inlineDisplayDiagnostic.formula,
        line: inlineDisplayDiagnostic.line,
        layout: inlineDisplayDiagnostic.layout,
        measured
      });
    }

    if (hasTextAround && lineRect.width > 0 && rect.width >= lineRect.width * 0.9) {
      reportLatexLayoutWarning({
        code: "inline-display-widget-measured-wide",
        severity: "warning",
        message: "A mixed-line display math widget is almost as wide as its CodeMirror line and may squeeze surrounding text.",
        from: inlineDisplayDiagnostic.from,
        to: inlineDisplayDiagnostic.to,
        formula: inlineDisplayDiagnostic.formula,
        line: inlineDisplayDiagnostic.line,
        layout: inlineDisplayDiagnostic.layout,
        measured
      });
    }
  });
}

function buildLivePreviewDecorations(state: EditorState, revealActiveLine = true) {
  const text = state.doc.toString();
  const latexRanges = findLatexRanges(text);
  const wikiLinks = findWikiLinkRanges(text);
  const problemLinks = findProblemLinkRanges(text);
  const previewRanges = [...latexRanges, ...wikiLinks];
  const joinedLinePreviewAnchor = state.field(suppressLatexPreviewAfterLineJoin);
  const joinedLinePreview =
    joinedLinePreviewAnchor === null ? null : state.doc.lineAt(joinedLinePreviewAnchor);
  const decorations = latexRanges.flatMap((range) => {
    const renderMode = latexPreviewRenderMode(text, range);
    const renderDisplayMode = renderMode === "display";
    const useBlockLayout = renderDisplayMode && latexPreviewUsesBlockDecoration(text, range);
    const visualBlockLayout = latexPreviewUsesCenteredLine(text, range);
    const diagnostics = latexPreviewDiagnosticsForRange(text, range, renderDisplayMode, useBlockLayout);
    reportLatexPreviewDiagnostics(diagnostics);
    const widget = new LatexWidget(
      range.formula,
      text.slice(range.from, range.to),
      renderDisplayMode,
      useBlockLayout,
      visualBlockLayout,
      range.from,
      latexOpeningDelimiterLength(text, range.from),
      latexDiagnosticSignature(diagnostics),
      diagnostics
    );
    const activeSelectionLines =
      revealActiveLine &&
      state.field(previewFocusField) &&
      state.selection.ranges.some((selection) =>
        multilineSelectionOverlapsLatexLines(
          text,
          selection.anchor,
          selection.head,
          range.from,
          range.to
        )
      );
    const selectionOverlaps = selectionOverlapsRange(state, range.from, range.to);
    const suppressJoinedLinePreview = Boolean(
      joinedLinePreview
      && range.from <= joinedLinePreview.to
      && range.to >= joinedLinePreview.from
      && !selectionOverlaps
    );
    const revealSource = activeSelectionLines || selectionOverlaps || suppressJoinedLinePreview;
    const selectionSpansLineBreak = state.selection.ranges.some((selection) =>
      selectionSpansLineBreakInsideLatexRange(text, range, selection.from, selection.to)
    );

    if (revealSource) {
      const activeDecorations = findLatexSyntaxTokens(text, range).map((token) =>
        Decoration.mark({ class: `cm-latex-token cm-latex-${token.kind}` }).range(token.from, token.to)
      );

      if (
        renderDisplayMode
        && !activeSelectionLines
        && !suppressJoinedLinePreview
        && !selectionSpansLineBreak
      ) {
        activeDecorations.push(
          Decoration.widget({
            widget,
            block: useBlockLayout,
            side: 1
          }).range(range.to)
        );
      }

      return activeDecorations;
    }

    return [
      ...(visualBlockLayout
        ? [Decoration.line({ class: "cm-latex-display-line" }).range(state.doc.lineAt(range.from).from)]
        : []),
      Decoration.replace({
        widget,
        block: useBlockLayout,
        inclusive: false
      }).range(range.from, range.to)
    ];
  });

  decorations.push(
    ...problemLinks.map((range) =>
      Decoration.mark({ class: "cm-md-problem-link" }).range(range.from, range.to)
    )
  );

  decorations.push(
    ...wikiLinks
      .filter((range) => !selectionOverlapsRange(state, range.from, range.to))
      .map((range) =>
        Decoration.replace({
          widget: new WikiLinkWidget(range.label, range.from),
          inclusive: false
        }).range(range.from, range.to)
      )
  );

  decorations.push(
    ...findMarkdownQuestionMarkers(text)
      .filter((marker) => marker.secondaryFrom !== null && marker.secondaryTo !== null)
      .map((marker) =>
        Decoration.mark({ class: "cm-md-question-mark" }).range(
          marker.compact ? marker.primaryFrom : marker.secondaryFrom!,
          marker.secondaryTo!
        )
      )
  );

  // Match layoutFigures, including numbered images outside the viewport
  // and the one whose Markdown source is currently being edited.
  let figureCount = 0;
  syntaxTree(state).iterate({
    enter(node) {
      if (overlapsRanges(node.from, node.to, previewRanges)) return;
      const parent = node.node.parent;
      const parentName = parent?.name ?? "";
      if (node.name === "Image") {
        const image = parseMarkdownImage(state.doc.sliceString(node.from, node.to));
        if (!image) return;
        const figureNumber = image.options.key ? ++figureCount : null;
        if (!selectionOverlapsRange(state, node.from, node.to)) {
          decorations.push(
            Decoration.replace({
              widget: new MarkdownImageWidget(image.alt, image.src, image.width, image.bordered, image.markdown, image.options, figureNumber, node.from, node.to),
              inclusive: false
            }).range(node.from, node.to)
          );
          return false;
        }
        return;
      }

      if (node.name === "ListMark") {
        const active = selectionOverlapsRange(state, node.from, node.to);
        if (!active) {
          const marker = state.doc.sliceString(node.from, node.to);
          decorations.push(
            Decoration.replace({
              widget: new MarkdownListMarkWidget(marker, node.from),
              inclusive: false
            }).range(node.from, node.to)
          );
        }
        return;
      }

      const isMarkup =
        node.name === "HeaderMark" ||
        node.name === "EmphasisMark" ||
        node.name === "CodeMark" ||
        node.name === "StrikethroughMark" ||
        node.name === "LinkMark" ||
        (node.name === "URL" && parentName === "Link");
      const activeFrom = isMarkup ? (parent?.from ?? node.from) : node.from;
      const activeTo = isMarkup ? (parent?.to ?? node.to) : node.to;
      const active = selectionOverlapsRange(state, activeFrom, activeTo);
      const level = headingLevel(node.name);
      const previewClass = markdownPreviewClass(
        node.name,
        node.name === "Emphasis" || node.name === "StrongEmphasis"
          ? state.doc.sliceString(node.from, node.to)
          : undefined
      );

      if (level) {
        decorations.push(
          Decoration.mark({ class: `cm-md-heading cm-md-heading-${level}` }).range(node.from, node.to)
        );
      }

      if (previewClass && !active) {
        decorations.push(Decoration.mark({ class: previewClass }).range(node.from, node.to));
      }

      if (!active && isMarkup && !markdownMarkupShouldRemainVisible(node.name)) {
        decorations.push(Decoration.replace({}).range(node.from, node.to));
      }
    }
  });

  return Decoration.set(decorations, true);
}

function liveMarkdownPreviewExtension(revealActiveLine = true) {
  return StateField.define<DecorationSet>({
    create: (state) => buildLivePreviewDecorations(state, revealActiveLine),
    update(decorations, transaction) {
      const focusChanged = transaction.effects.some((effect) => effect.is(setPreviewFocus));
      if (transaction.docChanged || transaction.selection || focusChanged) {
        return buildLivePreviewDecorations(transaction.state, revealActiveLine);
      }
      return decorations;
    },
    provide: (field) => EditorView.decorations.from(field)
  });
}

function titleInputExtensions(maxLength: number) {
  return [
    Prec.highest(keymap.of([
      { key: "Enter", run: () => true },
      { key: "Shift-Enter", run: () => true }
    ])),
    EditorView.domEventHandlers({
      paste(event, view) {
        const pastedText = event.clipboardData?.getData("text/plain");
        if (pastedText === undefined) return false;

        const selection = view.state.selection.main;
        const available = Math.max(0, maxLength - (view.state.doc.length - (selection.to - selection.from)));
        const titleText = pastedText.replace(/\s*[\r\n]+\s*/g, " ").slice(0, available);
        if (titleText === pastedText && pastedText.length <= available) return false;

        event.preventDefault();
        if (titleText) {
          view.dispatch({
            changes: { from: selection.from, to: selection.to, insert: titleText },
            selection: { anchor: selection.from + titleText.length },
            scrollIntoView: true
          });
        }
        return true;
      }
    }),
    EditorState.changeFilter.of((transaction) => (
      !transaction.docChanged || (transaction.newDoc.lines === 1 && transaction.newDoc.length <= maxLength)
    ))
  ];
}

const previewFocusEvents = EditorView.domEventHandlers({
  mousedown(_event, view) {
    schedulePreviewFocus(view, true);
    return false;
  },
  focusin(_event, view) {
    schedulePreviewFocus(view, true);
    return false;
  },
  focusout(event, view) {
    const relatedTarget = event.relatedTarget;
    if (relatedTarget instanceof Node && view.dom.contains(relatedTarget)) return false;
    schedulePreviewFocus(view, false);
    return false;
  }
});

export function MarkdownEditor({
  name,
  articlePages,
  initialValue = "",
  onValueChange,
  minHeight = "14rem",
  lineNumbers: showLineNumbers = true,
  mode = "document",
  placeholder,
  required = false,
  maxLength = Number.MAX_SAFE_INTEGER,
  ariaLabel,
  draftKey,
  localDrafts = true,
  resetSignal = null,
  confirmDraftSave = false,
  imageUploadEnabled = true,
  sourceUpdatedAt = null,
  characterGuide
}: MarkdownEditorProps) {
  const labels = useMarkdownEditorLabels();
  const titleMode = mode === "title";
  const resolvedMinHeight = titleMode ? "3.25rem" : minHeight;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [imageEdit, setImageEdit] = useState<ImageEdit | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const imageUploadingRef = useRef(false);
  const draftKeyRef = useRef<string | null>(null);
  const resetSignalRef = useRef(resetSignal);
  const markdownShortcutCompartmentRef = useRef(new Compartment());
  const latexShortcutCompartmentRef = useRef(new Compartment());
  const linkMenuRef = useRef<HTMLDivElement | null>(null);
  const linkResultsId = useId();
  const linkTargetInputRef = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState(initialValue);
  const onValueChangeRef = useRef(onValueChange);
  onValueChangeRef.current = onValueChange;
  useEffect(() => { onValueChangeRef.current?.(value); }, [value]);
  const [restoredDraftAt, setRestoredDraftAt] = useState<number | null>(null);
  const [conflictingDraft, setConflictingDraft] = useState<MarkdownDraft | null>(null);
  const [linkMenu, setLinkMenu] = useState<LinkMenuState | null>(null);
  const openLinkMenuRef = useRef<((x: number, y: number) => void) | null>(null);
  const [linkMenuPosition, setLinkMenuPosition] = useState<LinkMenuPosition | null>(null);
  const [linkTargetType, setLinkTargetType] = useState<LinkTargetType>("all");
  const [linkPage, setLinkPage] = useState(0);
  const [chapters, setChapters] = useState<ChapterOption[]>([]);
  const [chapterTarget, setChapterTarget] = useState("");
  const pageTargetRef = useRef<HTMLSelectElement | null>(null);
  const [linkTarget, setLinkTarget] = useState("");
  const [linkText, setLinkText] = useState("");
  const [linkSuggestions, setLinkSuggestions] = useState<LinkSuggestion[]>([]);
  const [linkSuggestionsLoading, setLinkSuggestionsLoading] = useState(false);
  const [selectedLink, setSelectedLink] = useState<LinkSuggestion | null>(null);
  const [availableLinkTypes, setAvailableLinkTypes] = useState<readonly string[]>(["concept", "problem"]);
  const [linkSearchError, setLinkSearchError] = useState(false);
  const [completedLinkSearch, setCompletedLinkSearch] = useState<string | null>(null);
  const [activeLinkResult, setActiveLinkResult] = useState(0);
  const [imageUploading, setImageUploading] = useState(false);
  const [imageUploadMessage, setImageUploadMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!hostRef.current || viewRef.current) return;
    const resolvedDraftKey = `${DRAFT_PREFIX}:${draftKey ?? `${window.location.pathname}:${name}`}`;
    const activeDraftKey = localDrafts && !titleMode ? resolvedDraftKey : null;
    draftKeyRef.current = activeDraftKey;
    if (!activeDraftKey) {
      removeMarkdownDraft(resolvedDraftKey);
      removeDraftSubmit(resolvedDraftKey);
    }
    const currentResetSignal = resetSignalValue(resetSignal);
    if (confirmDraftSave) {
      clearAcknowledgedEditorDrafts();
      if (activeDraftKey) removeDraftSubmit(activeDraftKey);
    }
    if (!confirmDraftSave && activeDraftKey && currentResetSignal !== null) {
      const submit = readDraftSubmit(activeDraftKey);
      const submittedThenChanged =
        submit &&
        Date.now() - submit.submittedAt <= DRAFT_SUBMIT_TTL_MS &&
        submit.signal !== currentResetSignal;
      if (submittedThenChanged) {
        removeMarkdownDraft(activeDraftKey);
      }
      if (submit && (submittedThenChanged || Date.now() - submit.submittedAt > DRAFT_SUBMIT_TTL_MS)) {
        removeDraftSubmit(activeDraftKey);
      }
    }
    const savedDraft = activeDraftKey ? readMarkdownDraft(activeDraftKey) : null;
    const draftConflicts = Boolean(
      savedDraft && markdownDraftConflictsWithSource(savedDraft, initialValue, sourceUpdatedAt)
    );
    const shouldRestoreDraft = Boolean(savedDraft && savedDraft.value !== initialValue && !draftConflicts);
    const startValue = shouldRestoreDraft && savedDraft ? savedDraft.value : initialValue;

    if (savedDraft && savedDraft.value === initialValue) {
      removeMarkdownDraft(resolvedDraftKey);
    }
    setValue(startValue);
    setRestoredDraftAt(shouldRestoreDraft && savedDraft ? savedDraft.updatedAt : null);
    setConflictingDraft(draftConflicts ? savedDraft : null);

    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: startValue,
        extensions: [
          showLineNumbers && !titleMode ? lineNumbers() : [],
          titleMode ? [] : jsxGraphFoldGutter,
          markdown(),
          history(),
          Prec.highest(keymap.of(historyKeymap)),
          Prec.highest(
            keymap.of([
              {
                key: "Backspace",
                run: (view) => deletePreviewBoundaryCharacter(view, "backward")
              },
              {
                key: "Delete",
                run: (view) => deletePreviewBoundaryCharacter(view, "forward")
              },
              {
                key: "ArrowLeft",
                run: (view) => enterLatexWithArrow(view, "backward")
              },
              {
                key: "ArrowRight",
                run: (view) => enterLatexWithArrow(view, "forward")
              },
              {
                key: "ArrowUp",
                run: (view) => enterLatexWithVerticalArrow(view, "up")
              },
              {
                key: "ArrowDown",
                run: (view) => enterLatexWithVerticalArrow(view, "down")
              }
            ])
          ),
          previewFocusField,
          imageSettings.of(setImageEdit),
          EditorView.clipboardInputFilter.of((text, state) => {
            if (!text.includes("mw-fig-")) return text;
            const { from, to } = state.selection.main;
            return pastedFigures(text, state.sliceDoc(0, from) + state.sliceDoc(to), browserUUID);
          }),
          imageClipboardLabels.of({ copy: labels.copyImage, copied: labels.imageCopied, failed: labels.imageCopyFailed }),
          suppressLatexPreviewAfterLineJoin,
          liveMarkdownPreviewExtension(!titleMode),
          previewFocusEvents,
          titleMode ? titleInputExtensions(maxLength) : displayMathLineBreakNormalizer,
          EditorView.domEventHandlers({
            paste: (event) => {
              if (!imageUploadEnabled) return false;
              const file = clipboardImageFile(event.clipboardData);
              if (!file) return false;

              event.preventDefault();
              void uploadImage(file);
              return true;
            }
          }),
          titleMode
            ? []
            : markdownShortcutCompartmentRef.current.of(markdownShortcutExtension(DEFAULT_MARKDOWN_HEADING_SHORTCUTS)),
          latexShortcutCompartmentRef.current.of(latexShortcutExtension(DEFAULT_LATEX_PREFERENCES, titleMode)),
          titleMode ? [] : [EditorView.lineWrapping, plainLineBreak],
          titleMode && placeholder ? editorPlaceholder(placeholder) : [],
          ariaLabel ? EditorView.contentAttributes.of({ "aria-label": ariaLabel }) : [],
          EditorView.theme({
            "&": {
              minHeight: resolvedMinHeight,
              background: "var(--panel)",
              color: "var(--ink)",
              fontSize: titleMode ? "16px" : "14px"
            },
            ".cm-content": {
              caretColor: "var(--editor-cursor)",
              fontFamily: "var(--font-sans)",
              padding: "14px"
            },
            ".cm-gutters": {
              background: "var(--panel-muted)",
              borderRight: "1px solid var(--line)",
              color: "var(--muted)"
            },
            ".cm-scroller": {
              minHeight: resolvedMinHeight
            },
            ".cm-cursor": {
              borderLeftColor: "var(--editor-cursor) !important",
              borderLeftWidth: "2px"
            },
            ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
              background: "var(--accent-soft)"
            },
            "&.cm-focused": {
              outline: "none"
            }
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const nextValue = update.state.doc.toString();
              setValue(nextValue);
              setRestoredDraftAt(null);
              setConflictingDraft(null);
              hostRef.current?.closest("form")?.dispatchEvent(new Event("input", { bubbles: true }));

              if (activeDraftKey) {
                if (nextValue === initialValue) {
                  removeMarkdownDraft(activeDraftKey);
                } else {
                  writeMarkdownDraft(activeDraftKey, nextValue, initialValue);
                }
              }
            }
          })
        ]
      })
    });

    viewRef.current = view;
    const host = hostRef.current;
    const outsideInteraction = (event: Event) => {
      const target = event.target as Node | null;
      const targetElement = target instanceof Element ? target : null;
      if (targetElement?.closest(".markdown-link-menu")) return;
      // WebKit can focus the parent dialog between mousedown and click on
      // a suggestion button. Do not unmount the picker before its click.
      if (event.type === "focusin" && targetElement?.matches("dialog.mw-image-settings")) return;

      if (!host.contains(target)) {
        schedulePreviewFocus(view, false);
        setLinkMenu(null);
      }
    };
    const openLinkMenu = (event: MouseEvent) => {
      const selection = view.state.selection.main;
      // Keep the browser context menu when no text is selected. The toolbar
      // button remains the discoverable way to create a link from scratch.
      if (selection.empty) return;
      if (!view.state.doc.sliceString(selection.from, selection.to).trim()) return;

      event.preventDefault();
      openLinkMenuRef.current?.(event.clientX, event.clientY);
    };
    host.addEventListener("contextmenu", openLinkMenu);
    document.addEventListener("focusin", outsideInteraction, true);
    document.addEventListener("mousedown", outsideInteraction, true);
    const form = host.closest("form");
    const markDraftSubmitted = () => {
      const key = draftKeyRef.current;
      if (confirmDraftSave) {
        if (key && form) markEditorDraftSubmission(form, key, view.state.doc.toString());
        return;
      }
      const currentResetSignal = resetSignalValue(resetSignalRef.current);
      if (!key || currentResetSignal === null) return;
      writeDraftSubmit(key, currentResetSignal);
    };
    form?.addEventListener("submit", markDraftSubmitted);

    return () => {
      host.removeEventListener("contextmenu", openLinkMenu);
      document.removeEventListener("focusin", outsideInteraction, true);
      document.removeEventListener("mousedown", outsideInteraction, true);
      form?.removeEventListener("submit", markDraftSubmitted);
      view.destroy();
      viewRef.current = null;
    };
  }, [confirmDraftSave, draftKey, imageUploadEnabled, initialValue, labels.copyImage, labels.imageCopied, labels.imageCopyFailed, localDrafts, minHeight, name, showLineNumbers, sourceUpdatedAt]);

  useEffect(() => {
    if (!linkMenu) return;
    window.requestAnimationFrame(() => (pageTargetRef.current ?? linkTargetInputRef.current)?.focus());
  }, [linkMenu]);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/editor-preferences", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled) return;
        const view = viewRef.current;
        if (!view) return;

        const shortcuts = markdownShortcutsFromApi(data);
        const latexPreferences = latexEditorPreferencesFromApi(data);
        view.dispatch({
          effects: [
            markdownShortcutCompartmentRef.current.reconfigure(markdownShortcutExtension(shortcuts)),
            latexShortcutCompartmentRef.current.reconfigure(latexShortcutExtension(latexPreferences, titleMode))
          ],
          annotations: previewOnly
        });
      })
      .catch(() => {
        // Defaults stay active if preferences are unavailable.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useLayoutEffect(() => {
    if (!linkMenu) {
      setLinkMenuPosition(null);
      return;
    }

    const menu = linkMenuRef.current;
    if (!menu) return;

    const updatePosition = () => {
      const nextPosition = clampLinkMenuPosition(linkMenu.x, linkMenu.y, menu);
      setLinkMenuPosition((currentPosition) =>
        currentPosition?.left === nextPosition.left && currentPosition.top === nextPosition.top ? currentPosition : nextPosition
      );
    };

    const updateAll = () => {
      const viewport = window.visualViewport;
      const root = document.documentElement;
      root.style.setProperty("--visual-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
      root.style.setProperty("--visual-viewport-width", `${viewport?.width ?? window.innerWidth}px`);
      updatePosition();
    };

    updateAll();
    window.addEventListener("resize", updateAll);
    window.visualViewport?.addEventListener("resize", updateAll);
    window.visualViewport?.addEventListener("scroll", updateAll);

    return () => {
      window.removeEventListener("resize", updateAll);
      window.visualViewport?.removeEventListener("resize", updateAll);
      window.visualViewport?.removeEventListener("scroll", updateAll);
    };
  }, [linkMenu, linkSuggestions.length, linkSuggestionsLoading, linkTarget, linkTargetType]);

  useEffect(() => {
    if (confirmDraftSave) { resetSignalRef.current = resetSignal; return; }
    if (resetSignalRef.current === resetSignal) return;

    const key = draftKeyRef.current;
    const previousResetSignal = resetSignalValue(resetSignalRef.current);
    if (!key || previousResetSignal === null || !freshDraftSubmitForSignal(key, previousResetSignal)) {
      resetSignalRef.current = resetSignal;
      return;
    }

    resetSignalRef.current = resetSignal;
    if (key) {
      removeMarkdownDraft(key);
      removeDraftSubmit(key);
    }
    setRestoredDraftAt(null);
    setConflictingDraft(null);
    setValue(initialValue);
    setLinkMenu(null);
    setLinkSuggestions([]);
    setSelectedLink(null);

    const view = viewRef.current;
    if (!view) return;

    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: initialValue
      },
      annotations: previewOnly
    });
  }, [confirmDraftSave, initialValue, resetSignal]);

  useEffect(() => {
    if (!linkMenu || linkTargetType === "page" || linkTargetType === "chapter" || linkTargetType === "external") {
      setLinkSuggestions([]);
      setLinkSuggestionsLoading(false);
      return;
    }
    const query = linkTarget.trim();
    const controller = new AbortController();
    setLinkSuggestions([]);
    setCompletedLinkSearch(null);
    setLinkSearchError(false);
    setActiveLinkResult(0);
    setLinkSuggestionsLoading(query.length >= 2 && !selectedLink);
    const timeout = window.setTimeout(() => {
      // Even an empty search returns the types the current user can access.
      const resolveSelected = selectedLink && (selectedLink.targetType === "concept" || selectedLink.targetType === "problem");
      const searchParams = new URLSearchParams({ q: selectedLink ? "" : query, type: resolveSelected ? selectedLink.targetType : linkTargetType });
      if (resolveSelected) searchParams.set("target", selectedLink.slug);
      fetch(`/api/links/suggest?${searchParams}`, {
        signal: controller.signal,
        cache: "no-store"
      })
        .then((response) => { if (!response.ok) throw new Error("Link search failed"); return response.json(); })
        .then((data: { results: LinkSuggestion[]; availableTypes: string[]; resolvedTarget?: LinkSuggestion | null }) => {
          if (controller.signal.aborted) return;
          setAvailableLinkTypes(data.availableTypes);
          const resolved = data.resolvedTarget;
          if (selectedLink && resolved && (selectedLink.slug !== resolved.slug || selectedLink.title !== resolved.title || selectedLink.titleHtml !== resolved.titleHtml)) {
            setSelectedLink(resolved);
            setLinkTarget(resolved.title);
          }
          setLinkSuggestions(selectedLink ? [] : data.results);
          setCompletedLinkSearch(`${linkTargetType}:${query}`);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setLinkSearchError(true);
          setLinkSuggestions([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLinkSuggestionsLoading(false);
        });
    }, 160);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [linkMenu, linkTarget, linkTargetType, selectedLink]);

  function discardDraft() {
    const key = draftKeyRef.current;
    if (key) removeMarkdownDraft(key);
    setRestoredDraftAt(null);
    setConflictingDraft(null);
    setValue(initialValue);
    viewRef.current?.dispatch({
      changes: {
        from: 0,
        to: viewRef.current.state.doc.length,
        insert: initialValue
      },
      annotations: previewOnly
    });
  }

  function restoreConflictingDraft() {
    if (!conflictingDraft) return;
    setConflictingDraft(null);
    setRestoredDraftAt(conflictingDraft.updatedAt);
    setValue(conflictingDraft.value);
    const key = draftKeyRef.current;
    if (key) writeMarkdownDraft(key, conflictingDraft.value, initialValue);
    viewRef.current?.dispatch({
      changes: {
        from: 0,
        to: viewRef.current.state.doc.length,
        insert: conflictingDraft.value
      },
      annotations: previewOnly
    });
  }

  const openLinkMenuAt = (x: number, y: number, caption?: CaptionLinkTarget) => {
    const view = viewRef.current;
    if (!view) return;

    const { from, to } = caption ?? view.state.selection.main;
    const selectedText = (caption ? caption.input.value.slice(from, to) : view.state.doc.sliceString(from, to)).trim();
    const external = caption && selectedText.match(/^\[([^\]\n]+)\]\((https?:\/\/\S+)\)$/i);
    const externalUrl = external?.[2] ?? (caption && imageSourceUrl(selectedText));
    const useUrl = caption?.external || Boolean(externalUrl);
    const pageLink = articlePages && selectedText.match(/^\[(.+)\]\(#page-([1-9]\d*)\)$/);
    const chapterLink = articlePages && selectedText.match(/^\[(.+)\]\(#((?:page-[1-9]\d*-)?section-[a-z0-9-]+)\)$/);
    setChapters(articlePages?.chapters() ?? []);
    setChapterTarget(chapterLink?.[2] ?? "");
    const existingLink = pageLink || chapterLink || useUrl ? null : parseEditorLink(selectedText);

    if (!caption) {
      view.focus();
      schedulePreviewFocus(view, true);
    }
    setLinkTargetType(useUrl ? "external" : chapterLink ? "chapter" : pageLink ? "page" : "all");
    setLinkPage(Number(pageLink?.[2]) || 0);
    setSelectedLink(existingLink ? { targetType: existingLink.targetType, slug: ensureSlug(existingLink.target, ""), title: existingLink.missingTitle ?? existingLink.target, missingTitle: existingLink.missingTitle, titleHtml: "", aliases: [] } : null);
    setLinkTarget(useUrl ? externalUrl ?? "" : existingLink?.missingTitle ?? existingLink?.target ?? cleanWikiLinkTarget(selectedText));
    setLinkText(external?.[1] ?? chapterLink?.[1] ?? pageLink?.[1] ?? existingLink?.label ?? selectedText);
    setLinkSearchError(false);
    setLinkSuggestions([]);
    setLinkMenu({ x, y, from, to, caption });
  };
  openLinkMenuRef.current = openLinkMenuAt;

  function closeLinkMenu() {
    setLinkMenu(null);
    setLinkSuggestions([]);
    setSelectedLink(null);
    (linkMenu?.caption?.input ?? viewRef.current)?.focus();
  }

  function changeLinkTargetType(targetType: LinkTargetType) {
    if (targetType === linkTargetType) return;
    if (targetType === "external" || linkTargetType === "external") setLinkTarget("");
    setLinkTargetType(targetType);
    setLinkSuggestions([]);
    setLinkSuggestionsLoading(false);
    setSelectedLink(null);
    setLinkSearchError(false);
    window.requestAnimationFrame(() => (pageTargetRef.current ?? linkTargetInputRef.current)?.focus());
  }

  function selectLinkSuggestion(suggestion: LinkSuggestion) {
    setLinkTarget(suggestion.title);
    setLinkSuggestions([]);
    setLinkSuggestionsLoading(false);
    setSelectedLink(suggestion);
    linkTargetInputRef.current?.focus();
  }

  function applyLinkMenu() {
    const view = viewRef.current;
    if (!view || !linkMenu || !canApplyLink) return;

    let { from, to } = linkMenu;
    let insert: string;
    if (linkTargetType === "page" || linkTargetType === "chapter") {
      // A word selected by double-click can include the following space.
      const source = linkMenu.caption?.input.value.slice(from, to) ?? view.state.doc.sliceString(from, to);
      if (source.trim()) {
        from += source.length - source.trimStart().length;
        to -= source.length - source.trimEnd().length;
      }
      const chapter = linkTargetType === "chapter" ? selectedChapter : undefined;
      const label = linkText.trim() || chapter?.label || "Page " + linkPage;
      insert = `[${label}](#${chapter?.target ?? "page-" + linkPage})`;
    } else if (linkTargetType === "external" && externalHref) {
      const url = externalHref.replaceAll("(", "%28").replaceAll(")", "%29");
      const label = (linkText.trim() || externalHref).replace(/[\[\]]/g, "\\$&");
      insert = "[" + label + "](" + url + ")";
    } else {
      insert = selectedLink ? editorLinkMarkup(selectedLink, linkText) : missingLink?.markup ?? "";
    }
    if (!insert) return;
    if (linkMenu.caption) {
      linkMenu.caption.replace(insert);
      closeLinkMenu();
      return;
    }
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      effects: setPreviewFocus.of(true),
      scrollIntoView: true
    });
    setLinkMenu(null);
    setLinkSuggestions([]);
    setSelectedLink(null);
    view.focus();
  }

  function handleLinkMenuWheel(event: WheelEvent<HTMLDivElement>) {
    const scroller = nearestLinkMenuScroller(event.target, event.currentTarget);

    event.preventDefault();
    event.stopPropagation();
    scroller.scrollTop += event.deltaY;
    scroller.scrollLeft += event.deltaX;
  }

  async function uploadImage(file: File) {
    const view = viewRef.current;
    if (!view) return;
    if (imageUploadingRef.current) {
      setImageUploadMessage("Wait for the current image upload to finish.");
      return;
    }

    const selection = view.state.selection.main;
    const selectedText = selection.empty ? "" : view.state.doc.sliceString(selection.from, selection.to);
    const body = new FormData();
    body.set("image", file);

    imageUploadingRef.current = true;
    setImageUploading(true);
    setImageUploadMessage(null);

    try {
      const response = await fetch("/api/images/upload", {
        method: "POST",
        body
      });
      const data = (await response.json().catch(() => null)) as ImageUploadResponse | null;

      if (!response.ok || !data?.ok) {
        throw new Error(imageUploadResponseError(response.status, data));
      }
      if (!data.image?.publicUrl) {
        throw new Error("The upload service accepted the image but did not return its public URL.");
      }

      const insert = blockInsertText(
        view,
        markdownImage(data.image.publicUrl, imageAltText(file.name, selectedText)),
        "line"
      );
      view.dispatch({
        changes: insert,
        selection: { anchor: insert.from + insert.insert.length },
        effects: setPreviewFocus.of(true),
        scrollIntoView: true
      });
      view.focus();
      setImageUploadMessage("Image inserted.");
      window.setTimeout(() => setImageUploadMessage(null), 2400);
    } catch (error) {
      setImageUploadMessage(imageUploadNetworkError(error));
    } finally {
      imageUploadingRef.current = false;
      setImageUploading(false);
    }
  }

  function chooseImageFile() {
    setImageUploadMessage(null);
    imageInputRef.current?.click();
  }

  function insertJsxGraph() {
    const view = viewRef.current;
    if (!view) return;

    const insertion = blockInsertText(view, JSXGRAPH_MARKDOWN_TEMPLATE);
    view.dispatch({
      changes: insertion,
      selection: { anchor: insertion.from + insertion.insert.length },
      effects: setPreviewFocus.of(true),
      scrollIntoView: true
    });
    view.focus();
  }

  function insertFold() {
    const view = viewRef.current;
    if (!view) return;

    const selection = view.state.selection.main;
    const selectedText = view.state.doc.sliceString(selection.from, selection.to);
    const insertion = blockInsertText(view, markdownFoldBlock(selectedText));
    const titleStart = insertion.from + insertion.insert.indexOf(DEFAULT_MARKDOWN_FOLD_TITLE);
    view.dispatch({
      changes: insertion,
      selection: {
        anchor: titleStart,
        head: titleStart + DEFAULT_MARKDOWN_FOLD_TITLE.length
      },
      effects: setPreviewFocus.of(true),
      scrollIntoView: true
    });
    view.focus();
  }

  const cleanLinkTarget = cleanWikiLinkTarget(linkTarget);
  const hasExactSuggestion = linkSuggestions.some(suggestion =>
    [suggestion.title, suggestion.slug, ...suggestion.aliases].some(value => value.toLocaleLowerCase() === cleanLinkTarget.toLocaleLowerCase()));
  const missingLink = missingEditorLink(linkTargetType, linkTarget, linkText);
  const canLinkMissingPage = Boolean(missingLink) && availableLinkTypes.includes(linkTargetType) &&
    completedLinkSearch === `${linkTargetType}:${linkTarget.trim()}` &&
    !selectedLink && !linkSuggestionsLoading && !linkSearchError && !hasExactSuggestion;
  const externalHref = linkTargetType === "external" && imageSourceUrl(linkTarget.trim());
  const selectedChapter = chapters.find(chapter => chapter.target === chapterTarget);
  const canApplyLink = linkTargetType === "chapter" ? Boolean(selectedChapter)
    : linkTargetType === "external" ? Boolean(externalHref) : linkTargetType === "page"
    ? Boolean(articlePages && linkPage > 0 && linkPage <= articlePages.names.length && linkPage !== articlePages.current)
    : Boolean(selectedLink || canLinkMissingPage);
  const linkTypeLabels = {
    all: labels.linkTypeAll, concept: labels.linkTypeConcept, problem: labels.linkTypeProblem, exploration: labels.linkTypeExploration,
    mathematician: labels.linkTypeMathematician, history: labels.linkTypeHistory, reference: labels.linkTypeReference
  };
  const linkTypeIcons = { concept: <Shapes size={16} />, problem: <FileText size={16} />, exploration: <BookOpen size={16} />, mathematician: <UserRound size={16} />, history: <Clock size={16} />, reference: <BookOpen size={16} /> };

  return (
    <div className={titleMode ? "markdown-editor markdown-editor-title" : "markdown-editor"} data-mode={mode}>
      {imageEdit && <ImageSettings edit={imageEdit} fr={document.documentElement.lang === "fr"}
        openLink={target => {
          const rect = target.input.getBoundingClientRect();
          openLinkMenuAt(rect.left, rect.bottom + 4, target);
        }}
        close={() => {
          setLinkMenu(null);
          setImageEdit(null);
          requestAnimationFrame(() => viewRef.current?.focus());
        }} />}
      {!titleMode && conflictingDraft && (
        <div className="markdown-draft-notice" role="status">
          <span>{labels.localDraftConflict}</span>
          <button type="button" className="secondary" onClick={restoreConflictingDraft}>
            {labels.restoreLocalDraft}
          </button>
          <button type="button" className="secondary" onClick={discardDraft}>
            {labels.discardLocalDraft}
          </button>
        </div>
      )}
      {!titleMode && restoredDraftAt && (
        <div className="markdown-draft-notice">
          <span>Draft restored from {formatDraftTime(restoredDraftAt)}.</span>
          <button type="button" className="secondary" onClick={discardDraft}>
            {labels.discardDraft}
          </button>
        </div>
      )}
      {!titleMode && <div className="markdown-editor-toolbar" aria-label={labels.toolsAriaLabel}>
        {imageUploadEnabled && (
          <button
            type="button"
            className="secondary markdown-editor-tool-button"
            onClick={chooseImageFile}
            disabled={imageUploading}
            title={labels.insertImage}
          >
            {imageUploading ? <Loader2 size={14} aria-hidden="true" /> : <ImageIcon size={14} aria-hidden="true" />}
            <span>{imageUploading ? labels.uploading : labels.image}</span>
          </button>
        )}
        <button
          type="button"
          className="secondary markdown-editor-tool-button"
          onClick={insertJsxGraph}
          title={labels.insertJsxgraph}
        >
          <Orbit size={14} aria-hidden="true" />
          <span>{labels.jsxgraph}</span>
        </button>
        <button
          type="button"
          className="secondary markdown-editor-tool-button"
          onClick={insertFold}
          title={labels.insertCollapsible}
        >
          <ChevronDown size={14} aria-hidden="true" />
          <span>{labels.fold}</span>
        </button>
        <button
          type="button"
          className="secondary markdown-editor-tool-button"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            openLinkMenuAt(rect.left, rect.bottom + 4);
          }}
          title={labels.addLink}
        >
          <Link2 size={14} aria-hidden="true" />
          <span>{labels.link}</span>
        </button>
        {imageUploadEnabled && imageUploadMessage && (
          <span className="markdown-editor-toolbar-status">
            {imageUploadMessage}
          </span>
        )}
        {imageUploadEnabled && (
          <input
            ref={imageInputRef}
            type="file"
            className="markdown-editor-file-input"
            accept={IMAGE_UPLOAD_ACCEPT}
            aria-hidden="true"
            hidden
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              event.target.value = "";
              if (file) void uploadImage(file);
            }}
          />
        )}
      </div>}
      <div ref={hostRef} className="markdown-editor-host" />
      {characterGuide && value.length >= (characterGuide.revealAt ?? 0) && (
        <div
          className={`markdown-editor-character-guide${value.length > characterGuide.target ? " is-over" : ""}`}
        >
          <span>{characterGuide.label}</span>
          <strong>{value.length.toLocaleString()} / ~{characterGuide.target.toLocaleString()}</strong>
          {value.length > characterGuide.target && <span>{characterGuide.overflowMessage}</span>}
        </div>
      )}
      {!titleMode && /\\emph\s*\{/.test(value) && (
        <p className="markdown-editor-notation-note">
          <code>\emph&#123;texte&#125;</code> → <code>*texte*</code>
        </p>
      )}
      {linkMenu && <LinkMenuLayer caption={linkMenu.caption}>
        <div
          ref={linkMenuRef}
          className="markdown-link-menu"
          role="dialog"
          aria-label={labels.addLink}
          style={{ left: linkMenuPosition?.left ?? linkMenu.x, top: linkMenuPosition?.top ?? linkMenu.y }}
          onMouseDown={(event) => event.stopPropagation()}
          onWheel={handleLinkMenuWheel}
          onTouchMove={(event) => event.stopPropagation()}
          onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeLinkMenu(); } }}
        >
          <div className="markdown-link-menu-title">
            <span className="markdown-link-menu-icon" aria-hidden="true" />
            <strong>{labels.addLink}</strong>
          </div>
          <label className="markdown-link-menu-filter">
            <span>{labels.linkTypeAriaLabel}</span>
            <select value={linkTargetType} onChange={event => changeLinkTargetType(event.target.value as LinkTargetType)}>
              <option value="all">{labels.linkTypeAll}</option>
              {linkMenu.caption && <option value="external">{document.documentElement.lang === "fr" ? "Lien externe" : "External link"}</option>}
              {articlePages && articlePages.names.length > 1 && <option value="page">{labels.linkTypeArticlePage}</option>}
              {(chapters.length > 0 || linkTargetType === "chapter") && <option value="chapter">{labels.linkTypeChapter}</option>}
              {EDITOR_LINK_TYPES.filter(type => availableLinkTypes.includes(type)).map(type =>
                <option key={type} value={type}>{linkTypeLabels[type]}</option>)}
            </select>
          </label>
          {linkTargetType === "external" ? (
            <label>
              <span>URL</span>
              <input ref={linkTargetInputRef} type="url" value={linkTarget} autoComplete="off" placeholder="https://…"
                onChange={event => setLinkTarget(event.target.value)} onKeyDown={event => {
                  if (event.key === "Enter") { event.preventDefault(); if (canApplyLink) applyLinkMenu(); }
                }} />
              {linkTarget && !externalHref && <small role="alert">{document.documentElement.lang === "fr"
                ? "Utilisez une adresse http ou https." : "Use an http or https address."}</small>}
            </label>
          ) : linkTargetType === "chapter" && articlePages ? (
            <label>
              <span>{labels.linkChapterDestination}</span>
              <select ref={pageTargetRef} value={selectedChapter?.target ?? ""} onChange={event => setChapterTarget(event.target.value)}>
                <option value="" disabled>{labels.linkChooseChapter}</option>
                {chapters.map(({ target, page, label }) =>
                  <option key={target} value={target}>
                    {articlePages.names.length > 1 && "Page " + page + " · "}{label}
                  </option>)}
              </select>
            </label>
          ) : linkTargetType === "page" && articlePages ? (
            <label>
              <span>{labels.linkPageDestination}</span>
              <select ref={pageTargetRef} value={linkPage} onChange={event => setLinkPage(Number(event.target.value))}>
                <option value={0} disabled>{labels.linkChoosePage}</option>
                {articlePages.names.map((name, i) =>
                  <option key={i} value={i + 1} disabled={i + 1 === articlePages.current}>
                    Page {i + 1}{name && " · " + name}
                  </option>)}
              </select>
            </label>
          ) : <>
          <label>
            <span className="field-label-with-help">
              {labels.linkSearch}
              <FieldHelp text={labels.linkSearchHelp} />
            </span>
            <input
              ref={linkTargetInputRef}
              value={linkTarget}
              autoComplete="off"
              maxLength={80}
              onChange={event => {
                setSelectedLink(null);
                setLinkSuggestions([]);
                setLinkSearchError(false);
                setLinkSuggestionsLoading(event.target.value.trim().length >= 2);
                setLinkTarget(event.target.value);
              }}
              onKeyDown={event => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const next = Math.max(0, Math.min(linkSuggestions.length - 1, activeLinkResult + (event.key === "ArrowDown" ? 1 : -1)));
                  setActiveLinkResult(next);
                  linkMenuRef.current?.querySelectorAll(".markdown-link-menu-results button")[next]?.scrollIntoView({ block: "nearest" });
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  if (!selectedLink && linkSuggestions.length) selectLinkSuggestion(linkSuggestions[activeLinkResult] ?? linkSuggestions[0]);
                  else if (canApplyLink) applyLinkMenu();
                }
              }}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={linkSuggestions.length > 0}
              aria-controls={linkResultsId}
              aria-activedescendant={linkSuggestions.length ? `${linkResultsId}-${activeLinkResult}` : undefined}
              placeholder={labels.linkSearchPlaceholder}
            />
          </label>
          {selectedLink ? <div className="markdown-link-menu-selected" role="status" data-link-type={selectedLink.targetType}>
            <span aria-hidden="true">✓</span>
            <span>{selectedLink.titleHtml ? <MarkdownInline html={selectedLink.titleHtml} /> : selectedLink.title}</span>
            <small>{linkTypeLabels[selectedLink.targetType]}</small>
          </div> : <>
            <div role="status" className="markdown-link-menu-status">
              {linkSearchError ? labels.linkSearchError : linkSuggestionsLoading ? labels.linkSearching :
                cleanLinkTarget.length < 2 ? labels.linkSearchMinimum : !linkSuggestions.length ? labels.linkNoResults : null}
            </div>
            <div id={linkResultsId} className="markdown-link-menu-results" role="listbox" aria-label={labels.linkSearch}>
              {linkSuggestions.map((suggestion, index) => (
                <button key={`${suggestion.targetType}:${suggestion.slug}`} id={`${linkResultsId}-${index}`} type="button"
                  data-link-type={suggestion.targetType}
                  role="option" aria-selected={index === activeLinkResult}
                  onFocus={() => setActiveLinkResult(index)}
                  onClick={() => selectLinkSuggestion(suggestion)}>
                  <span className="markdown-link-result-icon" aria-hidden="true">{linkTypeIcons[suggestion.targetType]}</span>
                  <strong><MarkdownInline html={suggestion.titleHtml} /></strong>
                  <small>{linkTypeLabels[suggestion.targetType]}{suggestion.meta ? ` · ${suggestion.meta}` : ""}</small>
                </button>
              ))}
            </div>
            {linkSuggestions.length >= 20 && <small>{labels.linkRefineSearch}</small>}
            {canLinkMissingPage && missingLink && <div className="markdown-link-menu-new">
              <span>{(linkTargetType === "concept" ? labels.newConceptLink : labels.newLibraryLink).replace("{target}", () => cleanLinkTarget)}</span>
              <a href={missingLink.createHref} target="_blank" rel="noreferrer">{labels.createPage}</a>
            </div>}
          </>}
          </>}
          <details className="markdown-link-menu-text" open={linkTargetType === "external" || undefined}>
            <summary>{labels.linkEditText}</summary>
            <label>
              <span className="field-label-with-help">{labels.textShown}<FieldHelp text={labels.textShownHelp} /></span>
              <input value={linkText} onChange={event => setLinkText(event.target.value)} placeholder={labels.textShownPlaceholder}
                onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); if (canApplyLink) applyLinkMenu(); } }} />
            </label>
          </details>
          {selectedLink && selectedLink.titleHtml && linkText !== selectedLink.title && (
            <button type="button" className="secondary" onClick={() => setLinkText(selectedLink.title)}>
              {labels.linkUseCurrentTitle}
            </button>
          )}
          <div className="markdown-link-menu-actions">
            <button type="button" className="secondary" onClick={closeLinkMenu}>{labels.cancel}</button>
            <button type="button" onClick={applyLinkMenu} disabled={!canApplyLink}>{labels.addLink}</button>
          </div>
        </div>
      </LinkMenuLayer>}
      {titleMode ? (
        <textarea
          name={name}
          value={value}
          onChange={() => undefined}
          required={required}
          maxLength={maxLength}
          className="markdown-title-native-control"
          tabIndex={-1}
          aria-hidden="true"
          onInvalid={(event) => {
            event.preventDefault();
            viewRef.current?.focus();
          }}
        />
      ) : (
        <textarea name={name} value={value} readOnly hidden aria-hidden="true" />
      )}
    </div>
  );
}
