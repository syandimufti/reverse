import { useEffect, useState } from "react";
import * as api from "./api";
import type { CommitDetails, Stash } from "./api";
import type { OpenedFile, RunAction } from "./RepoView";
import { FileList } from "./FileList";

type Props = {
  repoPath: string;
  stash: Stash;
  busy: boolean;
  openedFile: OpenedFile | null;
  run: RunAction;
  onOpenFile: (opened: OpenedFile) => void;
  onDelete: () => void;
  onClose: () => void;
};

// git stores the untracked files of a stash in a third parent commit.
async function loadStash(repoPath: string, hash: string): Promise<CommitDetails[]> {
  const tracked = await api.commitDetails(repoPath, hash);
  const untracked = tracked.parents[2];
  return untracked ? [tracked, await api.commitDetails(repoPath, untracked)] : [tracked];
}

export function StashPanel({
  repoPath,
  stash,
  busy,
  openedFile,
  run,
  onOpenFile,
  onDelete,
  onClose,
}: Props) {
  const [commits, setCommits] = useState<CommitDetails[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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
          <button disabled={busy} onClick={onDelete}>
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
    </aside>
  );
}
