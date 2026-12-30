import { useEffect, useState } from "react";
import * as api from "./api";
import type { Diff, Repo } from "./api";
import type { OpenedFile } from "./App";

const MARKS = { context: " ", added: "+", removed: "-", note: "" };

type Props = { repo: Repo; opened: OpenedFile; onClose: () => void };

export function DiffView({ repo, opened, onClose }: Props) {
  const [diff, setDiff] = useState<Diff | null>(null);
  const [error, setError] = useState<string | null>(null);

  // `repo` is a dependency so that a refresh also reloads the open file.
  useEffect(() => {
    let current = true;
    setError(null);
    api.fileDiff(repo.path, opened.source, opened.file).then(
      (loaded) => current && setDiff(loaded),
      (reason) => current && setError(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [repo, opened]);

  return (
    <div className="diff">
      <header>
        <strong>{opened.file.path}</strong>
        <button onClick={onClose}>Back to graph</button>
      </header>
      <div className="diff-body">
        {error && <p className="empty">{error}</p>}
        {diff?.binary && <p className="empty">Binary file. There is no text diff to show.</p>}
        {diff && !diff.binary && diff.hunks.length === 0 && (
          <p className="empty">No changes to the file's text.</p>
        )}
        <table>
          {diff?.hunks.map((hunk) => (
            <tbody key={hunk.header}>
              <tr className="hunk">
                <td colSpan={3}>{hunk.header}</td>
              </tr>
              {hunk.lines.map((line, index) => (
                <tr key={index} className={line.kind}>
                  <td className="number">{line.old}</td>
                  <td className="number">{line.new}</td>
                  <td className="code">
                    {MARKS[line.kind]}
                    {line.text}
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
        {diff?.truncated && <p className="empty">Only the first 5,000 lines are shown.</p>}
      </div>
    </div>
  );
}
