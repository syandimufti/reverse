import { type FormEvent } from "react";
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
  message: string;
  onMessage: (message: string) => void;
};

// A staged rename has to be unstaged through both of its paths.
const pathsOf = (files: FileChange[]) =>
  files.flatMap((file) => (file.originalPath ? [file.originalPath, file.path] : [file.path]));

export function WorkingPanel({
  repo,
  busy,
  openedFile,
  run,
  onOpenFile,
  message,
  onMessage,
}: Props) {
  const { staged, unstaged } = repo.status;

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
    if (await run("Committing", () => api.commit(repo.path, message), "commit")) onMessage("");
  };
  const openedPathIn = (...kinds: OpenedFile["source"]["kind"][]) =>
    openedFile && kinds.includes(openedFile.source.kind) ? openedFile.file.path : undefined;

  return (
    <aside className="panel">
      <div className="panel-scroll">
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
          onChange={(event) => onMessage(event.target.value)}
        />
        <button className="primary" disabled={busy || !message.trim() || staged.length === 0}>
          {`Commit to ${repo.branch ?? "detached HEAD"}`}
        </button>
      </form>
    </aside>
  );
}
