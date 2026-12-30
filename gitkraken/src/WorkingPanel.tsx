import { useEffect, useState, type FormEvent } from "react";
import * as api from "./api";
import type { FileChange, Repo } from "./api";
import type { OpenedFile, RunAction } from "./RepoView";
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
  const { operation } = repo;
  const mergeMessage = operation?.kind === "merge" ? operation.message : null;
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (mergeMessage) setMessage(mergeMessage);
  }, [mergeMessage]);

  const stage = async (files: FileChange[]) => {
    onOpenFile(null);
    await run("Staging", () => api.stage(repo.path, pathsOf(files)));
  };
  const markResolved = async (file: FileChange) => {
    onOpenFile(null);
    await run("Resolving", () => api.markResolved(repo.path, file.path));
  };
  const unstage = async (files: FileChange[]) => {
    onOpenFile(null);
    await run("Unstaging", () => api.unstage(repo.path, pathsOf(files)));
  };
  const commit = async (event: FormEvent) => {
    event.preventDefault();
    onOpenFile(null);
    if (await run("Committing", () => api.commit(repo.path, message), "commit")) setMessage("");
  };
  const abortMerge = async () => {
    onOpenFile(null);
    if (await run("Aborting merge", () => api.abortMerge(repo.path))) setMessage("");
  };

  const openedPathIn = (...kinds: OpenedFile["source"]["kind"][]) =>
    openedFile && kinds.includes(openedFile.source.kind) ? openedFile.file.path : undefined;

  return (
    <aside className="panel">
      {operation?.kind === "merge" && (
        <div className="merge-banner">
          <p>
            {conflicted.length > 0
              ? "Merge in progress. Open each conflict to resolve it."
              : "Merge in progress. Commit to finish it."}
          </p>
          <button disabled={busy} onClick={abortMerge}>
            Abort merge
          </button>
        </div>
      )}
      {operation === null && conflicted.length > 0 && (
        <div className="merge-banner">
          <p>
            These changes conflict with your files. Open each conflict to resolve it. If they came
            from a stash, the stash was kept, so you can delete it when you are done.
          </p>
        </div>
      )}
      {operation?.kind === "rebase" && (
        <div className="merge-banner">
          <p>
            {conflicted.length > 0
              ? "Rebase stopped. Open each conflict to resolve it. Here, “current” is the branch you are rebasing onto and “incoming” is your commit."
              : "Rebase stopped. Continue to finish it."}
          </p>
          <div className="commit-actions">
            <button
              className="primary"
              disabled={busy || conflicted.length > 0}
              onClick={() => run("Continuing rebase", () => api.continueRebase(repo.path))}
            >
              Continue
            </button>
            <button
              disabled={busy}
              title="Leave out the commit that caused the stop"
              onClick={() => run("Skipping commit", () => api.skipRebase(repo.path))}
            >
              Skip commit
            </button>
            <button
              disabled={busy}
              onClick={() => run("Aborting rebase", () => api.abortRebase(repo.path))}
            >
              Abort rebase
            </button>
          </div>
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
              action={{ label: "Mark resolved", disabled: busy, onClick: markResolved }}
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
      {operation?.kind !== "rebase" && (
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
              busy ||
              !message.trim() ||
              conflicted.length > 0 ||
              (staged.length === 0 && mergeMessage === null)
            }
          >
            {`Commit to ${repo.branch ?? "detached HEAD"}`}
          </button>
        </form>
      )}
    </aside>
  );
}
