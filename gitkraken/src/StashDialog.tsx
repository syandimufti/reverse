import { useEffect, useRef, useState, type FormEvent } from "react";
import * as api from "./api";
import type { RunAction } from "./RepoView";

type Props = { repoPath: string; run: RunAction; onClose: () => void };

export function StashDialog({ repoPath, run, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState("");
  const [includeUntracked, setIncludeUntracked] = useState(true);

  useEffect(() => dialog.current?.showModal(), []);

  const save = (event: FormEvent) => {
    event.preventDefault();
    onClose();
    void run("Stashing", () => api.saveStash(repoPath, message.trim(), includeUntracked));
  };

  return (
    <dialog ref={dialog} onClose={onClose}>
      <form onSubmit={save}>
        <h2>Stash changes</h2>
        <p className="muted">
          Puts your uncommitted changes aside so you can bring them back later.
        </p>
        <input
          autoFocus
          aria-label="Stash message"
          placeholder="Message (optional)"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={includeUntracked}
            onChange={(event) => setIncludeUntracked(event.target.checked)}
          />
          Include new files that Git doesn't track yet
        </label>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Stash changes</button>
        </div>
      </form>
    </dialog>
  );
}
