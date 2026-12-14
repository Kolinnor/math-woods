// Store the note with the article so proposals, link indexing and revisions stay atomic.
// Ordinary introductory quotes must remain part of the article.
const prefix = "<!-- mw:hatnote -->\n> ";

export function splitConceptNote(markdown: string) {
  const match = /^<!-- mw:hatnote -->\r?\n> ([^\r\n]+)\r?\n\r?\n/.exec(markdown);
  return match ? { note: match[1], body: markdown.slice(match[0].length) } : { note: "", body: markdown };
}

export function withConceptNote(body: string, value: string) {
  const note = value.replace(/[\r\n]+/g, " ").trim();
  return note && body.trim() ? prefix + note + "\n\n" + body : body;
}
