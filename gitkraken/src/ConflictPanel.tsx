import { useState, type FormEvent } from "react";
import * as api from "./api";
import type { FileChange, Repo, Side } from "./api";
import type { Confirmation } from "./ConfirmDialog";
import { sidesOf } from "./conflictText";
import { showMenu } from "./contextMenu";
import { FileList } from "./FileList";
import { FileTree } from "./FileTree";
import { Icon } from "./Icon";
import type { OpenedFile, RunAction } from "./RepoView";
import { useStored } from "./useStored";

const NAMES = { merge: "Merge", rebase: "Rebase", cherryPick: "Cherry pick", revert: "Revert" };
const DOING = {
  merge: ["Merging", "into"],
  rebase: ["Rebasing", "onto"],
  cherryPick: ["Cherry picking", "into"],
  revert: ["Reverting", "on"],
};

type Props = {
  repo: Repo;
  busy: boolean;
  openedFile: OpenedFile | null;
  run: RunAction;
  onOpenFile: (opened: OpenedFile | null) => void;
  onConfirm: (confirmation: Confirmation) => void;
  message: string;
  onMessage: (message: string) => void;
};

/** Replaces the working changes panel while an action waits for conflicts to be resolved. */
export function ConflictPanel({
  repo,
  busy,
  openedFile,
  run,
  onOpenFile,
  onConfirm,
  message,
  onMessage,
}: Props) {
  const [view, setView] = useStored<"path" | "tree">("fileView", "path");
  const [descending, setDescending] = useState(false);
  const { staged, unstaged, conflicted } = repo.status;
  const { operation } = repo;
  const sides = sidesOf(repo);
  const name = operation && NAMES[operation.kind];
  const [doing, relation] = operation ? DOING[operation.kind] : ["Applying", "to"];
  const moving = operation?.kind === "rebase" ? operation.branch : sides.incoming.name;
  const direction = descending ? -1 : 1;
  const sorted = (files: FileChange[]) =>
    files.toSorted((a, b) => direction * a.path.localeCompare(b.path));
  const Files = view === "tree" ? FileTree : FileList;

  const markResolved = (files: FileChange[]) =>
    run("Resolving", () =>
      api.markResolved(
        repo.path,
        files.map((file) => file.path),
      ),
    );
  const takeSide = (file: FileChange, side: Side) =>
    run("Resolving", () => api.takeSide(repo.path, file.path, side));
  const openMenu = (file: FileChange) => {
    if (busy) return;
    void showMenu([
      { text: `Take A: ${sides.current.name}`, action: () => takeSide(file, "current") },
      { text: `Take B: ${sides.incoming.name}`, action: () => takeSide(file, "incoming") },
      { item: "Separator" },
      { text: "Mark resolved", action: () => markResolved([file]) },
    ]);
  };

  const commit = async (event: FormEvent) => {
    event.preventDefault();
    onOpenFile(null);
    if (await run("Committing", () => api.commit(repo.path, message), "commit")) onMessage("");
  };
  const abort = () =>
    onConfirm({
      title: `Abort the ${name?.toLowerCase()}?`,
      detail: "Your branch goes back to where it was. The conflicts you already resolved will be lost.",
      action: `Abort ${name?.toLowerCase()}`,
      onConfirm: async () => {
        onOpenFile(null);
        if (await run("Aborting", () => api.abortOperation(repo.path))) onMessage("");
      },
    });

  return (
    <aside className="panel conflict-panel">
      <p className={conflicted.length > 0 ? "panel-title warning" : "panel-title"}>
        <Icon name={conflicted.length > 0 ? "warning" : "check"} />
        {conflicted.length > 0 ? `${name ?? "Stash"} conflicts detected` : "All conflicts resolved"}
      </p>
      <p className="operation">
        {doing} <b className="side-incoming">{moving}</b> {relation}{" "}
        <b className="side-current">{sides.current.name}</b>
      </p>
      <div className="file-options">
        <button
          title={descending ? "Sort A to Z" : "Sort Z to A"}
          onClick={() => setDescending(!descending)}
        >
          {descending ? "Z–A" : "A–Z"}
        </button>
        <div className="segments">
          <button aria-pressed={view === "path"} onClick={() => setView("path")}>
            Path
          </button>
          <button aria-pressed={view === "tree"} onClick={() => setView("tree")}>
            Tree
          </button>
        </div>
      </div>
      <div className="panel-scroll">
        <h3>
          Conflicted files ({conflicted.length})
          <button
            disabled={busy || conflicted.length === 0}
            title="For files you already fixed in another editor"
            onClick={() => markResolved(conflicted)}
          >
            Mark all resolved
          </button>
        </h3>
        {conflicted.length > 0 ? (
          <Files
            files={sorted(conflicted)}
            openedPath={openedFile?.file.path}
            onOpen={(file) => onOpenFile({ source: { kind: "conflicted" }, file })}
            onMenu={openMenu}
          />
        ) : (
          <p className="muted note">
            {operation?.kind === "merge" && "Commit below to finish the merge."}
            {operation &&
              operation.kind !== "merge" &&
              "Continue below, or skip the commit if nothing is left of it."}
          </p>
        )}
        {unstaged.length > 0 && (
          <>
            <h3>Unstaged files ({unstaged.length})</h3>
            <FileList
              files={sorted(unstaged)}
              openedPath={
                openedFile && openedFile.source.kind !== "staged" ? openedFile.file.path : undefined
              }
              onOpen={(file) =>
                onOpenFile({
                  source: { kind: file.status === "?" ? "untracked" : "unstaged" },
                  file,
                })
              }
              action={{
                label: "Stage",
                disabled: busy,
                onClick: (file) => run("Staging", () => api.stage(repo.path, [file.path])),
              }}
            />
          </>
        )}
        <h3>Resolved files ({staged.length})</h3>
        <Files
          files={sorted(staged)}
          openedPath={openedFile?.source.kind === "staged" ? openedFile.file.path : undefined}
          onOpen={(file) => onOpenFile({ source: { kind: "staged" }, file })}
        />
      </div>
      {operation?.kind === "merge" && (
        <form className="commit-form" onSubmit={commit}>
          <textarea
            aria-label="Commit message"
            placeholder="Commit message"
            rows={4}
            value={message}
            onChange={(event) => onMessage(event.target.value)}
          />
          <div className="finish">
            <button
              className="primary"
              disabled={busy || !message.trim() || conflicted.length > 0}
              title={conflicted.length > 0 ? "Resolve every conflict first" : undefined}
            >
              Commit and merge
            </button>
            <button type="button" className="abort" disabled={busy} onClick={abort}>
              Abort merge
            </button>
          </div>
        </form>
      )}
      {operation && operation.kind !== "merge" && (
        <div className="commit-form">
          <div className="finish">
            <button
              className="primary"
              disabled={busy || conflicted.length > 0}
              title={conflicted.length > 0 ? "Resolve every conflict first" : undefined}
              onClick={() => run("Continuing", () => api.continueOperation(repo.path))}
            >
              Continue
            </button>
            <button
              disabled={busy}
              title="Leave out the commit that caused the stop"
              onClick={() => run("Skipping commit", () => api.skipOperation(repo.path))}
            >
              Skip commit
            </button>
            <button className="abort" disabled={busy} onClick={abort}>
              Abort
            </button>
          </div>
        </div>
      )}
      {!operation && (
        <p className="muted note">
          If these changes came from a stash, the stash was kept. You can delete it when you are
          done.
        </p>
      )}
    </aside>
  );
}
