type Props = { text: string; html: string | undefined };

/** `html` comes from the highlighter, which escapes the file's own text. */
export function Code({ text, html }: Props) {
  return html === undefined ? <>{text}</> : <span dangerouslySetInnerHTML={{ __html: html }} />;
}
