import { findMarkdownCodeRanges, isEscaped, overlapsRanges } from "./markdown-ranges.ts";

export const CAPTION_LIMIT = 600;
export type MarkdownImageWidth = number;

export type Placement = "center" | "left" | "right" | "inline";
export type FigureOptions = {
  placement?: Placement;
  // Percentage of the free space, measured from the nearest edge.
  inset?: number;
  // Wrapped text lines above an image anchored to a long paragraph.
  rows?: number;
  caption?: string;
  hideCaption?: boolean;
  credit?: string;
  source?: string;
  license?: string;
  reference?: number;
  page?: number;
  location?: string;
  key?: string;
};

export const MAX_WRAP_WIDTH = 55;
export const MAX_WRAP_ROWS = 24;

export function isWrapped({ placement }: FigureOptions) {
  return placement === "left" || placement === "right";
}

export function horizontalPosition(figure: FigureOptions) {
  const inset = figure.inset ?? 0;
  return figure.placement === "left" ? inset : figure.placement === "right" ? 100 - inset : 50;
}

export function wrapFigure(figure: FigureOptions, position: number, rows = figure.rows): FigureOptions {
  const x = Math.round(Math.max(0, Math.min(100, position)) * 10) / 10;
  return { ...figure, placement: x <= 50 ? "left" : "right",
    inset: Math.round(Math.min(x, 100 - x) * 10) / 10 || undefined,
    rows: rows ? Math.min(MAX_WRAP_ROWS, Math.max(0, Math.round(rows))) : undefined };
}

export function figureInset(figure: FigureOptions, width: number) {
  return Math.round((100 - Math.min(width, MAX_WRAP_WIDTH)) * (figure.inset ?? 0) * 10) / 1000;
}

export function imageSourceUrl(value?: string) {
  if (!value) return;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url.href;
  } catch { /* Invalid sources never become links. */ }
}

export function legacyImageInfo(title: string) {
  const fields = title.split(" | ");
  const [credit, license, source] = fields.length === 3 ? fields : [];
  return { credit, license, source: imageSourceUrl(source), details: fields.length === 3 ? "" : title };
}

// The fragment stays in Markdown only. Encode delimiters, links and LaTeX so
// neither the Markdown parser nor the formula scanner interprets these fields.
export function encodeFigure(options: FigureOptions) {
  const bytes = new TextEncoder().encode(JSON.stringify(options));
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decodeFigure(value?: string): FigureOptions | undefined {
  if (!value || value.length > 20000 || !/^[\w-]+$/.test(value)) return;
  try {
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(
      atob(value.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0)
    )));
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    const figure: FigureOptions = {};
    if (["center", "left", "right", "inline"].includes(data.placement)) figure.placement = data.placement;
    if (isWrapped(figure)) {
      if (Number.isFinite(data.inset) && data.inset > 0 && data.inset <= 50) figure.inset = data.inset;
      if (Number.isInteger(data.rows) && data.rows > 0 && data.rows <= MAX_WRAP_ROWS) figure.rows = data.rows;
    }
    for (const key of ["caption", "credit", "license", "location"] as const) {
      if (typeof data[key] === "string" && data[key].trim()) figure[key] = data[key].trim().slice(0, key === "caption" ? CAPTION_LIMIT : 240);
    }
    if (data.hideCaption === true) figure.hideCaption = true;
    if (typeof data.key === "string" && /^[a-z0-9-]{8,48}$/.test(data.key)) figure.key = data.key;
    if (typeof data.source === "string" && data.source.length <= 2048) figure.source = imageSourceUrl(data.source);
    for (const key of ["reference", "page"] as const) {
      if (Number.isInteger(data[key]) && data[key] > 0 && data[key] <= 2147483647) figure[key] = data[key];
    }
    return figure;
  } catch { return; }
}

const FIGURE_PREFIX = "mw-fig-";

// Expose the caption to link discovery and page reordering without treating the
// source URL, credit or alt text as Markdown. Never rewrite a code example.
export function figureCaptions(markdown: string) {
  const captions: { from: number; to: number; figure: FigureOptions; caption: string }[] = [];
  if (!markdown.includes(FIGURE_PREFIX)) return captions;
  const code = findMarkdownCodeRanges(markdown);
  for (const match of markdown.matchAll(/!\[[^\]\n]*\]\(https?:\/\/[^\s]*?[#&]mw-fig-([\w-]+)/g)) {
    const start = match.index!;
    const to = start + match[0].length;
    if (isEscaped(markdown, start) || overlapsRanges(start, to, code)) continue;
    const figure = decodeFigure(match[1]);
    if (figure?.caption) captions.push({ from: to - match[1].length, to, figure, caption: figure.caption });
  }
  return captions;
}

// Duplicating a numbered figure in the same editor must not redirect existing
// links to the copy. Moving it (cut/paste) and copying to a new text keep its key.
export function pastedFigures(text: string, remaining: string, newKey: () => string) {
  const pattern = /(!\[[^\]\n]*\]\(https?:\/\/[^\s]*?[#&]mw-fig-)([\w-]+)/g;
  const keys = new Set(Array.from(remaining.matchAll(pattern), match => decodeFigure(match[2])?.key));
  const remap = new Map<string, string>();
  const result = text.replace(pattern, (match, prefix, encoded) => {
    const figure = decodeFigure(encoded);
    if (!figure?.key || !keys.has(figure.key)) return match;
    const key = newKey();
    remap.set(figure.key, key);
    return prefix + encodeFigure({ ...figure, key });
  });
  return result.replace(/\]\(#mw-figure-([a-z0-9-]+)\)/g,
    (match, key) => remap.has(key) ? "](#mw-figure-" + remap.get(key) + ")" : match);
}
const WIDTH_FRAGMENT_PREFIX = "mw-width-";
const BORDER_FRAGMENT = "mw-border";
const MIN_IMAGE_WIDTH = 5;
const MAX_IMAGE_WIDTH = 100;

export function normalizeMarkdownImageWidth(value: unknown): MarkdownImageWidth {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 100;
  return Math.min(MAX_IMAGE_WIDTH, Math.max(MIN_IMAGE_WIDTH, Math.round(parsed)));
}

export function markdownImageSrcWithWidth(src: string, width: MarkdownImageWidth, bordered = false, figure?: FigureOptions) {
  const { src: clean, figure: previous } = markdownImageSizingFromSrc(src);
  const options = figure ?? previous;
  const url = new URL(clean);
  const normalizedWidth = normalizeMarkdownImageWidth(width);
  const fragments = [
    normalizedWidth === 100 ? null : `${WIDTH_FRAGMENT_PREFIX}${normalizedWidth}`,
    bordered ? BORDER_FRAGMENT : null,
    options && Object.keys(options).length ? FIGURE_PREFIX + encodeFigure(options) : null
  ].filter(Boolean);
  url.hash = fragments.join("&");
  return url.toString();
}

export function markdownImageSizingFromSrc(src: string): {
  src: string;
  width: MarkdownImageWidth;
  bordered: boolean;
  figure?: FigureOptions;
} {
  let url: URL;

  try {
    url = new URL(src);
  } catch {
    return { src, width: 100, bordered: false };
  }

  let hash;
  try { hash = decodeURIComponent(url.hash.slice(1)); }
  catch { return { src, width: 100, bordered: false }; }
  const fragments = hash.split("&").filter(Boolean);
  const widthFragment = fragments.find((fragment) => fragment.startsWith(WIDTH_FRAGMENT_PREFIX));
  const widthMatch = widthFragment?.match(/^mw-width-(\d{1,3}(?:\.\d+)?)$/) ?? null;
  const isImageMetadata = fragments.length > 0 && fragments.every(
    (fragment) => fragment === BORDER_FRAGMENT || fragment.startsWith(FIGURE_PREFIX) || /^mw-width-\d{1,3}(?:\.\d+)?$/.test(fragment)
  );
  const width = isImageMetadata && widthMatch ? normalizeMarkdownImageWidth(widthMatch[1]) : 100;
  const bordered = isImageMetadata && fragments.includes(BORDER_FRAGMENT);

  const figure = isImageMetadata ? decodeFigure(fragments.find(f => f.startsWith(FIGURE_PREFIX))?.slice(FIGURE_PREFIX.length)) : undefined;
  if (isImageMetadata) url.hash = "";

  return {
    src: url.toString(),
    width,
    bordered,
    ...(figure ? { figure } : {})
  };
}
