import hljs from "highlight.js/lib/common";

const MAX_LENGTH = 300_000;

/** Returns one HTML string per line, or null when the file has no known language. */
export function highlightLines(text: string, path: string): string[] | null {
  const language = path.split(/[./]/).at(-1)!.toLowerCase();
  if (text.length > MAX_LENGTH || !hljs.getLanguage(language)) return null;
  const html = hljs.highlight(text, { language, ignoreIllegals: true }).value;
  // A token such as a block comment can span lines, so its tags are closed and opened again.
  let open: string[] = [];
  return html.split("\n").map((line) => {
    const start = open.join("");
    for (const [tag] of line.matchAll(/<span[^>]*>|<\/span>/g)) {
      open = tag === "</span>" ? open.slice(0, -1) : [...open, tag];
    }
    return start + line + "</span>".repeat(open.length);
  });
}
