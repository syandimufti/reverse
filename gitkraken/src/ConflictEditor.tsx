import { useEffect, useState } from "react";
import * as api from "./api";
import type { ConflictedFile, Section, Side } from "./api";
import type { RunAction } from "./RepoView";

type Conflict = Extract<Section, { kind: "conflict" }>;
type Resolutions = (string | null)[];

const CONTEXT_LINES = 3;

// Keeps unsaved choices when the editor is closed and opened again.
const drafts = new Map<string, Resolutions>();

const isConflict = (section: Section): section is Conflict => section.kind === "conflict";
const withPlainNewlines = (text: string) => text.replaceAll("\r\n", "\n");

function Context({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const lines = withPlainNewlines(text).replace(/\n$/, "").split("\n");
  if (text === "") return null;
  const hidden = lines.length - CONTEXT_LINES * 2;
  if (expanded || hidden <= 1) return <pre className="context">{lines.join("\n")}</pre>;
  return (
    <>
      <pre className="context">{lines.slice(0, CONTEXT_LINES).join("\n")}</pre>
      <button className="expand" onClick={() => setExpanded(true)}>
        Show {hidden} unchanged lines
      </button>
      <pre className="context">{lines.slice(-CONTEXT_LINES).join("\n")}</pre>
    </>
  );
}

type SideProps = { title: string; label: string; text: string; chosen: boolean; onUse: () => void };

function ConflictSide({ title, label, text, chosen, onUse }: SideProps) {
  return (
    <div className={chosen ? "side chosen" : "side"}>
      <header>
        <strong>{title}</strong>
        <span className="muted" title={label}>
          {label}
        </span>
        <button aria-pressed={chosen} onClick={onUse}>
          Use {title.toLowerCase()}
        </button>
      </header>
      <pre>{text === "" ? <em>Nothing here (lines removed)</em> : withPlainNewlines(text)}</pre>
    </div>
  );
}

type Props = {
  repoPath: string;
  path: string;
  busy: boolean;
  run: RunAction;
  onClose: () => void;
};

export function ConflictEditor({ repoPath, path, busy, run, onClose }: Props) {
  const [file, setFile] = useState<ConflictedFile | null>(null);
  const [resolutions, setResolutions] = useState<Resolutions>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api.loadConflict(repoPath, path).then(
      (loaded) => {
        if (!current) return;
        setFile(loaded);
        if (!loaded.text) return;
        const draft = drafts.get(`${repoPath}\n${path}\n${loaded.text.fingerprint}`);
        setResolutions(draft ?? loaded.text.sections.filter(isConflict).map(() => null));
      },
      (reason) => current && setError(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [repoPath, path]);

  const text = file?.text;

  const update = (next: Resolutions) => {
    drafts.set(`${repoPath}\n${path}\n${text?.fingerprint}`, next);
    setResolutions(next);
  };
  const resolve = (index: number, resolution: string) =>
    update(resolutions.map((existing, other) => (other === index ? resolution : existing)));

  const save = async () => {
    if (!text) return;
    const complete = resolutions.filter((resolution) => resolution !== null);
    const saved = await run("Saving", () =>
      api.saveConflict(repoPath, path, text.fingerprint, complete),
    );
    if (saved) drafts.delete(`${repoPath}\n${path}\n${text.fingerprint}`);
    onClose();
  };
  const takeSide = async (side: Side) => {
    await run("Resolving", () => api.takeSide(repoPath, path, side));
    onClose();
  };

  const remaining = resolutions.filter((resolution) => resolution === null).length;
  let conflictIndex = -1;

  return (
    <div className="conflict-editor">
      <header className="center-header">
        <strong>{path}</strong>
        {text && resolutions.length > 0 && (
          <span className="muted">
            {remaining === 0
              ? "All conflicts resolved"
              : `${remaining} of ${resolutions.length} left`}
          </span>
        )}
        <button onClick={onClose}>Back to graph</button>
        {text && (
          <button className="primary" disabled={busy || remaining > 0} onClick={save}>
            Save and mark resolved
          </button>
        )}
      </header>
      <div className="conflict-body">
        {error && <p className="empty">{error}</p>}
        {file && !text && (
          <div className="whole-file">
            <p>
              {file.inCurrent && file.inIncoming
                ? "This file can't be merged line by line. Choose which version to keep, or fix it in your own editor and mark it resolved."
                : "One side deleted this file and the other changed it. Choose whether to keep it."}
            </p>
            <button disabled={busy} onClick={() => takeSide("current")}>
              {file.inCurrent ? "Keep the current version" : "Delete the file (current)"}
            </button>
            <button disabled={busy} onClick={() => takeSide("incoming")}>
              {file.inIncoming ? "Keep the incoming version" : "Delete the file (incoming)"}
            </button>
          </div>
        )}
        {text && resolutions.length === 0 && (
          <p className="empty">
            No conflict markers are left in this file. Save to mark it resolved.
          </p>
        )}
        {text && resolutions.length > 1 && (
          <div className="use-all">
            <button onClick={() => update(text.sections.filter(isConflict).map((c) => c.current))}>
              Use current everywhere
            </button>
            <button onClick={() => update(text.sections.filter(isConflict).map((c) => c.incoming))}>
              Use incoming everywhere
            </button>
          </div>
        )}
        {text?.sections.map((section, position) => {
          if (!isConflict(section)) return <Context key={position} text={section.text} />;
          conflictIndex += 1;
          const index = conflictIndex;
          const resolution = resolutions[index];
          const both = section.current + section.incoming;
          return (
            <section key={position} className="conflict" aria-label={`Conflict ${index + 1}`}>
              <div className="sides">
                <ConflictSide
                  title="Current"
                  label={text.currentLabel}
                  text={section.current}
                  chosen={resolution === section.current}
                  onUse={() => resolve(index, section.current)}
                />
                <ConflictSide
                  title="Incoming"
                  label={text.incomingLabel}
                  text={section.incoming}
                  chosen={resolution === section.incoming}
                  onUse={() => resolve(index, section.incoming)}
                />
              </div>
              {section.base !== null && (
                <details>
                  <summary>Before both changes</summary>
                  <pre>{withPlainNewlines(section.base)}</pre>
                </details>
              )}
              <div className="result">
                <header>
                  <strong>Result</strong>
                  <button aria-pressed={resolution === both} onClick={() => resolve(index, both)}>
                    Use both
                  </button>
                </header>
                <textarea
                  aria-label={`Result of conflict ${index + 1}`}
                  placeholder="Choose a side above, or type the result here"
                  spellCheck={false}
                  rows={Math.min(Math.max((resolution ?? "").split("\n").length, 2), 16)}
                  value={withPlainNewlines(resolution ?? "")}
                  onChange={(event) => resolve(index, event.target.value)}
                />
                {resolution === "" && (
                  <p className="muted">These lines will be removed from the file.</p>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
