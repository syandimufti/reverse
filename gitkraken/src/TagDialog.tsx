import { useEffect, useRef, useState, type FormEvent } from "react";
import * as api from "./api";
import type { RunAction } from "./RepoView";

type Props = {
  repoPath: string;
  hash: string;
  annotated: boolean;
  run: RunAction;
  onClose: () => void;
};

export function TagDialog({ repoPath, hash, annotated, run, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => dialog.current?.showModal(), []);

  const create = (event: FormEvent) => {
    event.preventDefault();
    onClose();
    void run(`Creating ${name}`, () =>
      api.createTag(repoPath, name.trim(), hash, annotated ? message : null),
    );
  };

  return (
    <dialog ref={dialog} onClose={onClose}>
      <form onSubmit={create}>
        <h2>{annotated ? "New annotated tag" : "New tag"}</h2>
        <p className="muted">Points to {hash.slice(0, 7)}.</p>
        <input
          autoFocus
          aria-label="Tag name"
          placeholder="v1.0.0"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {annotated && (
          <textarea
            aria-label="Tag message"
            placeholder="Message"
            rows={3}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!name.trim() || (annotated && !message.trim())}>
            Create tag
          </button>
        </div>
      </form>
    </dialog>
  );
}
