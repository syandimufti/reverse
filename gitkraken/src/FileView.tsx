import { useRef, useState } from "react";
import type { DiffSource, FileChange, FileVersion, Repo } from "./api";
import { DiffView, type DiffLayout } from "./DiffView";
import { EditDialog } from "./EditDialog";
import { FileHistory } from "./FileHistory";
import { FileText } from "./FileText";
import { Icon } from "./Icon";
import type { RunAction } from "./RepoView";

const LAYOUTS: Record<DiffLayout, string> = { hunk: "Hunks", inline: "Inline", split: "Split" };
const HEADER_MARGIN = 40;

export type FileMode = "file" | "diff" | "blame" | "history";

const MODES: Record<FileMode, string> = {
  file: "File view",
  diff: "Diff view",
  blame: "Blame",
  history: "History",
};

type Props = {
  repo: Repo;
  source: DiffSource;
  file: FileChange;
  busy: boolean;
  run: RunAction;
  onSelect: (hash: string) => void;
  onOpenVersion: (version: FileVersion) => void;
  onClose: () => void;
};

export function FileView({ repo, source, file, busy, run, onSelect, onOpenVersion, onClose }: Props) {
  const [chosenMode, setMode] = useState<FileMode>("diff");
  const [layout, setLayout] = useState<DiffLayout>("hunk");
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [editing, setEditing] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const isUnchanged = file.status === "";
  const isDeleted = file.status === "D";
  const mode = isUnchanged && chosenMode === "diff" ? "file" : chosenMode;

  const jump = (direction: 1 | -1) => {
    if (!body.current) return;
    const from = body.current.scrollTop + HEADER_MARGIN;
    const changes = Array.from(body.current.querySelectorAll<HTMLElement>("[data-change]"));
    if (direction < 0) changes.reverse();
    const target = changes.find((change) => (change.offsetTop - from) * direction > 1);
    if (target) body.current.scrollTo({ top: target.offsetTop - HEADER_MARGIN });
  };

  return (
    <div className="file-view">
      <header className="center-header">
        <strong>{file.path}</strong>
        <button className="plain" aria-label="Close file" title="Close file" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="file-tools">
        <button disabled={isDeleted} onClick={() => setEditing(true)}>
          Edit this file
        </button>
        <div className="segments">
          {(Object.keys(MODES) as FileMode[]).map((value) => (
            <button
              key={value}
              aria-pressed={mode === value}
              disabled={(value === "diff" && isUnchanged) || (value !== "diff" && isDeleted)}
              onClick={() => setMode(value)}
            >
              {MODES[value]}
            </button>
          ))}
        </div>
        {mode === "diff" && (
          <>
            <div className="segments">
              <button aria-label="Previous change" title="Previous change" onClick={() => jump(-1)}>
                <Icon name="up" />
              </button>
              <button aria-label="Next change" title="Next change" onClick={() => jump(1)}>
                <Icon name="down" />
              </button>
            </div>
            <div className="segments">
              {(Object.keys(LAYOUTS) as DiffLayout[]).map((value) => (
                <button key={value} aria-pressed={layout === value} onClick={() => setLayout(value)}>
                  {LAYOUTS[value]}
                </button>
              ))}
            </div>
            <button
              aria-pressed={ignoreWhitespace}
              title="Hide changes that only affect spaces and tabs"
              onClick={() => setIgnoreWhitespace(!ignoreWhitespace)}
            >
              Ignore spaces
            </button>
          </>
        )}
        {mode !== "history" && (
          <button aria-pressed={wrap} title="Wrap long lines" onClick={() => setWrap(!wrap)}>
            Wrap
          </button>
        )}
      </div>
      <div className={wrap ? "diff-body wrap" : "diff-body"} ref={body}>
        {mode === "diff" && (
          <DiffView
            repo={repo}
            source={source}
            file={file}
            layout={layout}
            ignoreWhitespace={ignoreWhitespace}
            busy={busy}
            run={run}
          />
        )}
        {(mode === "file" || mode === "blame") && (
          <FileText
            repo={repo}
            source={source}
            path={file.path}
            blame={mode === "blame"}
            onSelect={onSelect}
          />
        )}
        {mode === "history" && (
          <FileHistory
            repoPath={repo.path}
            source={source}
            path={file.path}
            onOpen={(version) => {
              setMode("diff");
              onOpenVersion(version);
            }}
          />
        )}
      </div>
      {editing && (
        <EditDialog
          repoPath={repo.path}
          path={file.path}
          run={run}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}
