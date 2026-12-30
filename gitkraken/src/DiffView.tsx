import { useEffect, useRef, useState, type MouseEvent } from "react";
import * as api from "./api";
import type { Diff, DiffSource, FileChange, LineRef, Repo } from "./api";
import type { RunAction } from "./RepoView";

const MARKS = { context: " ", added: "+", removed: "-", note: "" };

const keyOf = ({ hunk, line }: LineRef) => `${hunk}:${line}`;

function changedLines(diff: Diff): LineRef[] {
  return diff.hunks.flatMap(({ lines }, hunk) =>
    lines.flatMap(({ kind }, line) =>
      kind === "added" || kind === "removed" ? [{ hunk, line }] : [],
    ),
  );
}

type Props = {
  repo: Repo;
  source: DiffSource;
  file: FileChange;
  busy: boolean;
  run: RunAction;
  onClose: () => void;
};

export function DiffView({ repo, source, file, busy, run, onClose }: Props) {
  const [diff, setDiff] = useState<Diff | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const fingerprint = useRef<string | null>(null);
  const anchor = useRef<number | null>(null);

  // `repo` is a dependency so that a refresh also reloads the open file.
  useEffect(() => {
    let current = true;
    setError(null);
    api.fileDiff(repo.path, source, file).then(
      (loaded) => {
        if (!current) return;
        if (loaded.fingerprint !== fingerprint.current) {
          fingerprint.current = loaded.fingerprint;
          anchor.current = null;
          setSelected(new Set());
        }
        setDiff(loaded);
      },
      (reason) => current && setError(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [repo, source, file]);

  const selectable =
    source.kind !== "commit" &&
    diff !== null &&
    !diff.truncated &&
    file.originalPath === null &&
    ["M", "A", "?"].includes(file.status);
  const verb = source.kind === "staged" ? "Unstage" : "Stage";
  const changes = diff ? changedLines(diff) : [];

  const toggle = (event: MouseEvent, ref: LineRef) => {
    const position = changes.findIndex((change) => keyOf(change) === keyOf(ref));
    const next = new Set(selected);
    if (event.shiftKey && anchor.current !== null) {
      const [first, last] = [anchor.current, position].sort((a, b) => a - b);
      for (const change of changes.slice(first, last + 1)) next.add(keyOf(change));
    } else if (!next.delete(keyOf(ref))) {
      next.add(keyOf(ref));
    }
    anchor.current = position;
    setSelected(next);
  };

  const apply = (selection: LineRef[]) =>
    diff &&
    run(verb === "Stage" ? "Staging lines" : "Unstaging lines", () =>
      api.applyLines(repo.path, source, file.path, diff.fingerprint, selection),
    );

  return (
    <div className="diff">
      <header className="center-header">
        <strong>{file.path}</strong>
        {selectable && changes.length > 0 && (
          <button
            className="primary"
            disabled={busy || selected.size === 0}
            onClick={() => apply(changes.filter((change) => selected.has(keyOf(change))))}
          >
            {selected.size === 0
              ? `Select lines to ${verb.toLowerCase()}`
              : `${verb} ${selected.size} ${selected.size === 1 ? "line" : "lines"}`}
          </button>
        )}
        <button onClick={onClose}>Back to graph</button>
      </header>
      <div className="diff-body">
        {error && <p className="empty">{error}</p>}
        {diff?.binary && <p className="empty">Binary file. There is no text diff to show.</p>}
        {diff && !diff.binary && diff.hunks.length === 0 && (
          <p className="empty">No changes to the file's text.</p>
        )}
        <table className={selectable ? "selectable" : undefined}>
          {diff?.hunks.map((hunk, hunkIndex) => (
            <tbody key={hunkIndex}>
              <tr className="hunk">
                <td colSpan={3}>
                  {hunk.header}
                  {selectable && (
                    <button
                      disabled={busy}
                      onClick={() => apply(changes.filter((change) => change.hunk === hunkIndex))}
                    >
                      {verb} hunk
                    </button>
                  )}
                </td>
              </tr>
              {hunk.lines.map((line, lineIndex) => {
                const ref = { hunk: hunkIndex, line: lineIndex };
                const canSelect = selectable && (line.kind === "added" || line.kind === "removed");
                return (
                  <tr
                    key={lineIndex}
                    className={selected.has(keyOf(ref)) ? `${line.kind} selected` : line.kind}
                  >
                    <td className="number">
                      {canSelect && (
                        <input
                          type="checkbox"
                          aria-label={`Select line: ${line.text}`}
                          checked={selected.has(keyOf(ref))}
                          onClick={(event) => toggle(event, ref)}
                          readOnly
                        />
                      )}
                      {line.old}
                    </td>
                    <td className="number">{line.new}</td>
                    <td className="code">
                      {MARKS[line.kind]}
                      {line.text}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
        {diff?.truncated && <p className="empty">Only the first 5,000 lines are shown.</p>}
      </div>
    </div>
  );
}
