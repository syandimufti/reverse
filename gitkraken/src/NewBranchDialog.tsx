import { useEffect, useRef, useState, type FormEvent } from "react";
import * as api from "./api";
import type { Repo } from "./api";
import type { RunAction } from "./RepoView";

type Props = { repo: Repo; start: string | null; run: RunAction; onClose: () => void };

export function NewBranchDialog({ repo, start, run, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");

  useEffect(() => dialog.current?.showModal(), []);

  const create = (event: FormEvent) => {
    event.preventDefault();
    onClose();
    // Before the first commit there is no position to return to.
    const undoKind = repo.head ? "createBranch" : undefined;
    void run(`Creating ${name}`, () => api.createBranch(repo.path, name.trim(), start), undoKind);
  };

  return (
    <dialog ref={dialog} onClose={onClose}>
      <form onSubmit={create}>
        <h2>New branch</h2>
        <p className="muted">Starts at {start?.slice(0, 7) ?? repo.branch ?? "HEAD"} and becomes the current branch.</p>
        <input
          autoFocus
          aria-label="Branch name"
          placeholder="feature/name"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!name.trim()}>
            Create branch
          </button>
        </div>
      </form>
    </dialog>
  );
}
