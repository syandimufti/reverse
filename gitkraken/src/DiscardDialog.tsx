import { useEffect, useRef } from "react";

export type BlockedSwitch = { error: string; onChoose: (discard: boolean) => void };

/** Shown when git refuses to switch because of uncommitted changes. */
export function DiscardDialog({ error, onChoose }: BlockedSwitch) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  // git indents the names of the files that are in the way.
  const files = error.split("\n").filter((line) => line.startsWith("\t"));

  return (
    <dialog ref={dialog} className="discard" onClose={() => onChoose(false)}>
      <div className="drop-options">
        <h2>You can't switch with these local changes</h2>
        <p className="muted">
          Commit or stash your changes first. Switching would overwrite{" "}
          {files.length === 1 ? "this file" : `these ${files.length} files`}:
        </p>
        <ul>
          {files.map((file) => (
            <li key={file}>{file.trim()}</li>
          ))}
        </ul>
        <p className="muted">
          Or discard all changes to tracked files, and the new files listed here. You can't get them
          back, not even with Undo. Other new files stay.
        </p>
        <div className="dialog-actions">
          <button autoFocus onClick={() => onChoose(false)}>
            Cancel
          </button>
          <button className="danger" onClick={() => onChoose(true)}>
            Discard all changes and switch
          </button>
        </div>
      </div>
    </dialog>
  );
}
