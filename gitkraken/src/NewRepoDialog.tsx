import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState, type FormEvent } from "react";
import * as api from "./api";

export type NewRepoKind = "clone" | "create";

type Props = {
  kind: NewRepoKind;
  folder: string | null;
  onCreated: (path: string) => void;
  onClose: () => void;
};

const CONNECTING = "Connecting…";
const plainText = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false };

/** Accepts the whole command too, because that is what Bitbucket's Clone button copies. */
const urlIn = (text: string) => text.trim().replace(/^git clone\s+/, "").split(/\s/)[0];

const nameIn = (url: string) =>
  url
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .split(/[/:]/)
    .at(-1)!;

export function NewRepoDialog({ kind, folder, onCreated, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [address, setAddress] = useState("");
  const [parent, setParent] = useState(folder);
  const [typedName, setTypedName] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const stopping = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => dialog.current?.showModal(), []);

  const url = urlIn(address);
  const name = (typedName ?? nameIn(url)).trim();
  const running = progress !== null;

  const chooseParent = async () => {
    const chosen = await open({
      directory: true,
      title: "Choose where to put the repository",
      defaultPath: parent ?? undefined,
    });
    if (chosen) setParent(chosen);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!parent) return;
    setError(null);
    stopping.current = false;
    setProgress(kind === "clone" ? CONNECTING : "Creating…");
    try {
      const path = await (kind === "clone"
        ? api.cloneRepo(url, parent, name, (line) => !stopping.current && setProgress(line))
        : api.createRepo(parent, name));
      onCreated(path);
    } catch (reason) {
      if (!stopping.current) setError(String(reason));
      setProgress(null);
    }
  };

  const stop = async () => {
    stopping.current = true;
    setProgress("Stopping…");
    await api.stopClone();
  };

  return (
    <dialog
      ref={dialog}
      className="new-repo"
      onKeyDown={(event) => {
        if (running && event.key === "Escape") event.preventDefault();
      }}
      onCancel={(event) => running && event.preventDefault()}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <h2>{kind === "clone" ? "Clone a repository" : "Create a repository"}</h2>
        {kind === "clone" && (
          <label>
            URL
            <input
              {...plainText}
              autoFocus
              placeholder="git@bitbucket.org:team/project.git"
              disabled={running}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </label>
        )}
        <label>
          Name
          <input
            {...plainText}
            autoFocus={kind === "create"}
            disabled={running}
            value={typedName ?? nameIn(url)}
            onChange={(event) => setTypedName(event.target.value)}
          />
        </label>
        <div className="location">
          <span className="muted" title={parent ?? undefined}>
            {parent ? `Goes in ${parent}/${name}` : "Choose where to put it"}
          </span>
          <button type="button" disabled={running} onClick={chooseParent}>
            {parent ? "Change folder" : "Choose folder"}
          </button>
        </div>
        {error && <pre className="failure">{error}</pre>}
        {running && (
          <p className="progress" role="status">
            {progress}
          </p>
        )}
        <div className="dialog-actions">
          {kind === "clone" && running ? (
            <button
              type="button"
              // git has not started yet while this shows.
              disabled={progress === CONNECTING || stopping.current}
              onClick={stop}
            >
              Stop cloning
            </button>
          ) : (
            <button type="button" disabled={running} onClick={onClose}>
              Cancel
            </button>
          )}
          <button
            className="primary"
            disabled={running || !parent || !name || (kind === "clone" && !url)}
          >
            {kind === "clone" ? "Clone" : "Create"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
