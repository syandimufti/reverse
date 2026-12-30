import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import type { FileText } from "./api";
import type { RunAction } from "./RepoView";

type Props = { repoPath: string; path: string; run: RunAction; onClose: () => void };

export function EditDialog({ repoPath, path, run, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState<FileText | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    api.readFile(repoPath, { kind: "unstaged" }, path).then(
      (loaded) => {
        if (loaded.text === null) return setError("This file is binary or too large to edit.");
        setFile(loaded);
        setText(loaded.text.replaceAll("\r\n", "\n"));
      },
      (reason) => setError(String(reason)),
    );
  }, [repoPath, path]);

  const isEdited = file !== null && text !== file.text?.replaceAll("\r\n", "\n");
  const save = async () => {
    if (!file) return;
    setSaving(true);
    setError(null);
    const saved = await run("Saving file", async () => {
      try {
        await api.saveFile(repoPath, path, file.fingerprint, text);
      } catch (reason) {
        setError(String(reason));
        throw reason;
      }
    });
    setSaving(false);
    if (saved) onClose();
  };

  return (
    <dialog
      ref={dialog}
      className="edit-dialog"
      onCancel={(event) => isEdited && event.preventDefault()}
      onClose={onClose}
    >
      <header className="center-header">
        <strong>{path}</strong>
        <button disabled={saving} onClick={onClose}>
          {isEdited ? "Discard edits" : "Cancel"}
        </button>
        <button className="primary" disabled={saving || !isEdited} onClick={save}>
          Save
        </button>
      </header>
      {error && <p className="notice">{error}</p>}
      <textarea
        aria-label={`Contents of ${path}`}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        disabled={!file}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </dialog>
  );
}
