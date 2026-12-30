import { useEffect, useMemo, useState } from "react";
import * as api from "./api";
import type { BlameLine, DiffSource, Repo } from "./api";
import { Code } from "./Code";
import { highlightLines } from "./highlight";

const UNCOMMITTED = /^0+$/;

type Props = {
  repo: Repo;
  source: DiffSource;
  path: string;
  blame: boolean;
  onSelect: (hash: string) => void;
};

export function FileText({ repo, source, path, blame, onSelect }: Props) {
  const [text, setText] = useState<string | null>(null);
  const [authors, setAuthors] = useState<BlameLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // `repo` is a dependency so that a refresh also reloads the open file.
  useEffect(() => {
    let current = true;
    const load = async () => {
      if (blame) {
        const lines = await api.blameFile(repo.path, source.kind === "commit" ? source.hash : null, path);
        if (!current) return;
        setAuthors(lines);
        setText(lines.map((line) => line.text).join("\n"));
      } else {
        const file = await api.readFile(repo.path, source, path);
        if (!current) return;
        setAuthors(null);
        setText(file.text);
        if (file.text === null) setError("This file is binary or too large to show.");
      }
    };
    setError(null);
    load().catch((reason) => current && setError(String(reason)));
    return () => {
      current = false;
    };
  }, [repo, source, path, blame]);

  const html = useMemo(() => (text === null ? null : highlightLines(text, path)), [text, path]);
  if (error) return <p className="empty">{error}</p>;
  if (text === null) return <p className="empty">Loading file…</p>;

  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return (
    <table>
      <tbody>
        {lines.map((line, index) => {
          const author = authors?.[index];
          const isFirst = author && author.hash !== authors[index - 1]?.hash;
          return (
            <tr key={index} className={isFirst ? "blame-start" : undefined}>
              {author && (
                <td className="blame">
                  {isFirst &&
                    (UNCOMMITTED.test(author.hash) ? (
                      "Not committed yet"
                    ) : (
                      <button title={author.subject} onClick={() => onSelect(author.hash)}>
                        <span>{author.author}</span>
                        {new Date(author.timestamp * 1000).toLocaleDateString()}
                      </button>
                    ))}
                </td>
              )}
              <td className="number">{index + 1}</td>
              <td className="code">
                <Code text={line} html={html?.[index]} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
