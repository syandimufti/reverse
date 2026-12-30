import { useEffect, useRef } from "react";
import * as api from "./api";
import type { Repo } from "./api";
import type { RunAction } from "./RepoView";
import type { BranchDrop } from "./dragBranch";

type Props = { repo: Repo; drop: BranchDrop; run: RunAction; onClose: () => void };

export function DropDialog({ repo, drop: { source, target }, run, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const isLocal = (name: string) => repo.branches.some((branch) => branch.name === name);

  const onBranch = async (name: string, label: string, action: () => Promise<void>) => {
    onClose();
    const ready =
      repo.branch === name ||
      (await run(`Switching to ${name}`, () => api.switchBranch(repo.path, name), "switch"));
    if (ready) await run(label, action, "move");
  };

  return (
    <dialog ref={dialog} onClose={onClose}>
      <div className="drop-options">
        <h2>
          {source} → {target}
        </h2>
        {isLocal(target) && (
          <button
            onClick={() =>
              onBranch(target, `Merging ${source}`, () => api.merge(repo.path, source))
            }
          >
            Merge {source} into {target}
          </button>
        )}
        {isLocal(source) && (
          <button
            onClick={() =>
              onBranch(source, `Rebasing ${source}`, () => api.rebaseOnto(repo.path, target))
            }
          >
            Rebase {source} onto {target}
          </button>
        )}
        {!isLocal(source) && !isLocal(target) && (
          <p className="muted">Both are remote branches. Track one of them first.</p>
        )}
        <button onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}
