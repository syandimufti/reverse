import { useEffect, useRef } from "react";
import type { Worktree } from "./api";

export type SharedChoice = "open" | "switch" | null;

type Props = { worktree: Worktree; onChoose: (choice: SharedChoice) => void };

export function SharedBranchDialog({ worktree, onChoose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog ref={dialog} className="shared-branch" onClose={() => onChoose(null)}>
      <div className="drop-options">
        <h2>{worktree.branch} is checked out in another worktree</h2>
        <code>{worktree.path}</code>
        <p className="muted">
          {worktree.isMissing
            ? "That folder no longer exists, so it is safe to switch here."
            : "You can work on it there, or switch here too. If both folders use the branch, a commit, pull or reset in one makes the other show changes you didn't make. Don't commit those, because that would undo the work."}
        </p>
        <div className="dialog-actions">
          <button onClick={() => onChoose(null)}>Cancel</button>
          <button
            className={worktree.isMissing ? "primary" : undefined}
            onClick={() => onChoose("switch")}
          >
            {worktree.isMissing ? "Switch here" : "Switch here anyway"}
          </button>
          {!worktree.isMissing && (
            <button className="primary" autoFocus onClick={() => onChoose("open")}>
              Open that worktree
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
