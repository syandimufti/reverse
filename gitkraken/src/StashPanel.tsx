import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import type { CommitDetails, Ref } from "./api";
import type { OpenedFile, RunAction } from "./RepoView";
import { FileList } from "./FileList";

type Props = {
  repoPath: string;
  stash: Ref;
  busy: boolean;
  openedFile: OpenedFile | null;
  run: RunAction;
  onOpenFile: (opened: OpenedFile) => void;
  onClose: () => void;
};

// git stores the untracked files of a stash in a third parent commit.
async function loadStash(repoPath: string, hash: string): Promise<CommitDetails[]> {
  const tracked = await api.commitDetails(repoPath, hash);
  const untracked = tracked.parents[2];
  return untracked ? [tracked, await api.commitDetails(repoPath, untracked)] : [tracked];
}

export function StashPanel({ repoPath, stash, busy, openedFile, run, onOpenFile, onClose }: Props) {
  const [commits, setCommits] = useState<CommitDetails[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const confirmation = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let current = true;
    loadStash(repoPath, stash.hash).then(
      (loaded) => current && setCommits(loaded),
      (reason) => current && setError(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [repoPath, stash.hash]);

  if (error) return <aside className="panel empty">{error}</aside>;
  if (!commits) return <aside className="panel empty">Loading stash…</aside>;

  const apply = async () => {
    onClose();
    await run("Applying stash", () => api.applyStash(repoPath, stash.hash));
  };
  const pop = async () => {
    onClose();
    await run("Popping stash", () => api.popStash(repoPath, stash.hash));
  };
  const remove = async () => {
    confirmation.current?.close();
    onClose();
    await run("Deleting stash", () => api.deleteStash(repoPath, stash.hash));
  };

  return (
    <aside className="panel">
      <div className="commit-info">
        <h2>{stash.name}</h2>
        <p className="muted">
          Stashed {new Date(commits[0].timestamp * 1000).toLocaleString()} by {commits[0].author}
        </p>
        <div className="commit-actions">
          <button
            className="primary"
            disabled={busy}
            title="Bring the changes back and delete the stash"
            onClick={pop}
          >
            Pop
          </button>
          <button disabled={busy} title="Bring the changes back and keep the stash" onClick={apply}>
            Apply
          </button>
          <button disabled={busy} onClick={() => confirmation.current?.showModal()}>
            Delete
          </button>
        </div>
      </div>
      {commits.map((commit, index) => (
        <section key={commit.hash}>
          <h3>
            {index === 0 ? "Changed files" : "New files"} ({commit.files.length})
          </h3>
          <FileList
            files={commit.files}
            openedPath={openedFile?.file.path}
            onOpen={(file) => onOpenFile({ source: { kind: "commit", hash: commit.hash }, file })}
          />
        </section>
      ))}
      <dialog ref={confirmation}>
        <div className="drop-options">
          <h2>Delete this stash?</h2>
          <p>{stash.name}</p>
          <p className="muted">The changes in it will be lost. Undo can't bring them back.</p>
          <div className="dialog-actions">
            <button onClick={() => confirmation.current?.close()}>Cancel</button>
            <button className="danger" onClick={remove}>
              Delete stash
            </button>
          </div>
        </div>
      </dialog>
    </aside>
  );
}
