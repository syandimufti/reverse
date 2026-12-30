import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import * as api from "./api";
import type { Diff, DiffLine, DiffSource, FileChange, LineRef, Repo } from "./api";
import { Code } from "./Code";
import { highlightLines } from "./highlight";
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

/** Highlights both sides of every hunk. The result is indexed by hunk, then by line. */
function highlightDiff(diff: Diff, path: string): (string | undefined)[][] {
  return diff.hunks.map(({ lines }) => {
    const result: (string | undefined)[] = [];
    for (const side of ["removed", "added"]) {
      const indexes = lines.flatMap(({ kind }, index) =>
        kind === side || kind === "context" ? [index] : [],
      );
      const html = highlightLines(indexes.map((index) => lines[index].text).join("\n"), path);
      if (html) indexes.forEach((index, position) => (result[index] = html[position]));
    }
    return result;
  });
}

/** Puts removed lines next to the added lines that replaced them. */
function pairLines(lines: DiffLine[]): [number | null, number | null][] {
  const pairs: [number | null, number | null][] = [];
  let removed: number[] = [];
  let added: number[] = [];
  const flush = () => {
    for (let row = 0; row < Math.max(removed.length, added.length); row++) {
      pairs.push([removed[row] ?? null, added[row] ?? null]);
    }
    removed = [];
    added = [];
  };
  lines.forEach(({ kind }, index) => {
    if (kind === "removed") {
      if (added.length > 0) flush();
      removed.push(index);
    } else if (kind === "added") {
      added.push(index);
    } else if (kind === "context") {
      flush();
      pairs.push([index, index]);
    }
  });
  flush();
  return pairs;
}

export type DiffLayout = "hunk" | "inline" | "split";

type Props = {
  repo: Repo;
  source: DiffSource;
  file: FileChange;
  layout: DiffLayout;
  ignoreWhitespace: boolean;
  busy: boolean;
  run: RunAction;
};

export function DiffView({ repo, source, file, layout, ignoreWhitespace, busy, run }: Props) {
  const [diff, setDiff] = useState<Diff | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const fingerprint = useRef<string | null>(null);
  const anchor = useRef<number | null>(null);
  const wholeFile = layout === "inline";
  const html = useMemo(() => diff && highlightDiff(diff, file.path), [diff, file.path]);

  // `repo` is a dependency so that a refresh also reloads the open file.
  useEffect(() => {
    let current = true;
    setError(null);
    api.fileDiff(repo.path, source, file, { ignoreWhitespace, wholeFile }).then(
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
  }, [repo, source, file, ignoreWhitespace, wholeFile]);

  // Staging and reverting rebuild the plain diff, so they need to see exactly that one.
  const isPlain = layout === "hunk" && !ignoreWhitespace;
  const canRevert =
    isPlain && source.kind === "commit" && file.status === "M" && diff !== null && !diff.truncated;
  const selectable =
    isPlain &&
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

  const revert = (hunk: number) =>
    diff &&
    source.kind === "commit" &&
    run("Reverting hunk", () =>
      api.revertHunk(repo.path, source.hash, file.path, diff.fingerprint, hunk),
    );

  const startsChange = (lines: DiffLine[], index: number) =>
    lines[index].kind !== "context" && (index === 0 || lines[index - 1].kind === "context");

  const splitSide = (hunk: number, index: number | null, side: "old" | "new") => {
    if (index === null) return <td className="gap" colSpan={2} />;
    const line = diff!.hunks[hunk].lines[index];
    return (
      <>
        <td className={`number ${line.kind}`}>{line[side]}</td>
        <td className={`code ${line.kind}`}>
          <Code text={line.text} html={html?.[hunk][index]} />
        </td>
      </>
    );
  };

  return (
    <>
      {selectable && changes.length > 0 && (
        <div className="stage-bar">
          <button
            className="primary"
            disabled={busy || selected.size === 0}
            onClick={() => apply(changes.filter((change) => selected.has(keyOf(change))))}
          >
            {selected.size === 0
              ? `Select lines to ${verb.toLowerCase()}`
              : `${verb} ${selected.size} ${selected.size === 1 ? "line" : "lines"}`}
          </button>
        </div>
      )}
      {error && <p className="empty">{error}</p>}
      {diff?.binary && <p className="empty">Binary file. There is no text diff to show.</p>}
      {diff && !diff.binary && diff.hunks.length === 0 && (
        <p className="empty">
          {ignoreWhitespace ? "Only whitespace changed." : "No changes to the file's text."}
        </p>
      )}
      <table className={layout === "split" ? "split" : selectable ? "selectable" : undefined}>
        {diff?.hunks.map((hunk, hunkIndex) => (
          <tbody key={hunkIndex}>
            {!wholeFile && (
              <tr className="hunk">
                <td colSpan={4}>
                  {hunk.header}
                  {selectable && (
                    <button
                      disabled={busy}
                      onClick={() => apply(changes.filter((change) => change.hunk === hunkIndex))}
                    >
                      {verb} hunk
                    </button>
                  )}
                  {canRevert && (
                    <button
                      disabled={busy}
                      title="Take this change back out of the file in your working folder"
                      onClick={() => revert(hunkIndex)}
                    >
                      Revert hunk
                    </button>
                  )}
                </td>
              </tr>
            )}
            {layout === "split"
              ? pairLines(hunk.lines).map(([left, right], index) => (
                  <tr
                    key={index}
                    data-change={startsChange(hunk.lines, left ?? right!) || undefined}
                  >
                    {splitSide(hunkIndex, left, "old")}
                    {splitSide(hunkIndex, right, "new")}
                  </tr>
                ))
              : hunk.lines.map((line, lineIndex) => {
                  const ref = { hunk: hunkIndex, line: lineIndex };
                  const isChange = line.kind === "added" || line.kind === "removed";
                  return (
                    <tr
                      key={lineIndex}
                      className={selected.has(keyOf(ref)) ? `${line.kind} selected` : line.kind}
                      data-change={startsChange(hunk.lines, lineIndex) || undefined}
                    >
                      <td className="number">
                        {selectable && isChange && (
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
                        <Code text={line.text} html={html?.[hunkIndex][lineIndex]} />
                      </td>
                    </tr>
                  );
                })}
          </tbody>
        ))}
      </table>
      {diff?.truncated && <p className="empty">Only the first 5,000 lines are shown.</p>}
    </>
  );
}
