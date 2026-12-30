import { useEffect, useState, type FormEvent } from "react";
import * as api from "./api";
import type { DiffSource, FileChange, Repo } from "./api";
import type { OpenedFile, RunAction } from "./App";
import { FileList } from "./FileList";

type Props = {
  repo: Repo;
  busy: boolean;
  openedFile: OpenedFile | null;
  run: RunAction;
  onOpenFile: (opened: OpenedFile | null) => void;
};

// A staged rename has to be unstaged through both of its paths.
const pathsOf = (files: FileChange[]) =>
  files.flatMap((file) => (file.originalPath ? [file.originalPath, file.path] : [file.path]));

export function WorkingPanel({ repo, busy, openedFile, run, onOpenFile }: Props) {
  const { staged, unstaged, conflicted } = repo.status;
  const merging = repo.mergeMessage !== null;
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (repo.mergeMessage) setMessage(repo.mergeMessage);
  }, [repo.mergeMessage]);

  const stage = async (files: FileChange[]) => {
    onOpenFile(null);
    await run("Staging", () => api.stage(repo.path, pathsOf(files)));
  };
  const unstage = async (files: FileChange[]) => {
    onOpenFile(null);
    await run("Unstaging", () => api.unstage(repo.path, pathsOf(files)));
  };
  const commit = async (event: FormEvent) => {
    event.preventDefault();
    onOpenFile(null);
    if (await run("Committing", () => api.commit(repo.path, message))) setMessage("");
  };
  const abortMerge = async () => {
    onOpenFile(null);
    if (await run("Aborting merge", () => api.abortMerge(repo.path))) setMessage("");
  };

  const openedPathIn = (...kinds: DiffSource["kind"][]) =>
    openedFile && kinds.includes(openedFile.source.kind) ? openedFile.file.path : undefined;

  return (
    <aside className="panel">
      {merging && (
        <div className="merge-banner">
          <p>
            {conflicted.length > 0
              ? "Merge in progress. Fix the conflicts in your editor, then mark each file resolved."
              : "Merge in progress. Commit to finish it."}
          </p>
          <button disabled={busy} onClick={abortMerge}>
            Abort merge
          </button>
        </div>
      )}
      <div className="panel-scroll">
        {conflicted.length > 0 && (
          <>
            <h3>Conflicts ({conflicted.length})</h3>
            <FileList
              files={conflicted}
              openedPath={openedPathIn("conflicted")}
              onOpen={(file) => onOpenFile({ source: { kind: "conflicted" }, file })}
              action={{ label: "Mark resolved", disabled: busy, onClick: (file) => stage([file]) }}
            />
          </>
        )}
        <h3>
          Unstaged ({unstaged.length})
          <button disabled={busy || unstaged.length === 0} onClick={() => stage(unstaged)}>
            Stage all
          </button>
        </h3>
        <FileList
          files={unstaged}
          openedPath={openedPathIn("unstaged", "untracked")}
          onOpen={(file) =>
            onOpenFile({ source: { kind: file.status === "?" ? "untracked" : "unstaged" }, file })
          }
          action={{ label: "Stage", disabled: busy, onClick: (file) => stage([file]) }}
        />
        <h3>
          Staged ({staged.length})
          <button disabled={busy || staged.length === 0} onClick={() => unstage(staged)}>
            Unstage all
          </button>
        </h3>
        <FileList
          files={staged}
          openedPath={openedPathIn("staged")}
          onOpen={(file) => onOpenFile({ source: { kind: "staged" }, file })}
          action={{ label: "Unstage", disabled: busy, onClick: (file) => unstage([file]) }}
        />
      </div>
      <form className="commit-form" onSubmit={commit}>
        <textarea
          aria-label="Commit message"
          placeholder="Commit message"
          rows={4}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
        <button
          className="primary"
          disabled={
            busy || !message.trim() || conflicted.length > 0 || (staged.length === 0 && !merging)
          }
        >
          {`Commit to ${repo.branch ?? "detached HEAD"}`}
        </button>
      </form>
    </aside>
  );
}
