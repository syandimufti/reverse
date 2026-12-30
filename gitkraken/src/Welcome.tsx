import { useEffect, useRef, useState, type FormEvent } from "react";
import * as api from "./api";
import { Icon } from "./Icon";
import logo from "./logo.png";
import { NewRepoDialog, type NewRepoKind } from "./NewRepoDialog";

const HOME = /^\/(Users|home)\/[^/]+/;

const shorten = (path: string) => path.replace(HOME, "~");

type Props = {
  recent: string[];
  folder: string | null;
  busy: boolean;
  onChoose: () => void;
  onChooseFolder: () => void;
  onOpen: (path: string) => void;
};

export function Welcome({ recent, folder, busy, onChoose, onChooseFolder, onOpen }: Props) {
  const [repos, setRepos] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState<NewRepoKind | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!folder) return;
    let current = true;
    setRepos(null);
    setError(null);
    api.findRepos(folder).then(
      (found) => current && setRepos(found),
      (reason) => current && setError(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [folder]);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.altKey || event.code !== "KeyF") return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  const words = search.toLowerCase().split(/\s+/);
  const matches = (path: string) => words.every((word) => shorten(path).toLowerCase().includes(word));
  const foundRecent = recent.filter(matches);
  const foundRepos = repos?.filter(matches);
  const first = foundRecent[0] ?? foundRepos?.[0];

  const openFirst = (event: FormEvent) => {
    event.preventDefault();
    if (first && search.trim() && !busy) onOpen(first);
  };

  const list = (paths: string[]) => (
    <ul>
      {paths.map((path) => (
        <li key={path}>
          <button className="repo-link" title={path} disabled={busy} onClick={() => onOpen(path)}>
            <strong>{path.split("/").at(-1)}</strong>
            <span>{shorten(path)}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="welcome">
      <header>
        <img src={logo} alt="" width="44" height="44" />
        <h1>Cosmo</h1>
        <button disabled={busy} onClick={() => setAdding("clone")}>
          Clone…
        </button>
        <button disabled={busy} onClick={() => setAdding("create")}>
          Create…
        </button>
        <button className="primary" disabled={busy} onClick={onChoose}>
          Open…
        </button>
      </header>
      <form onSubmit={openFirst}>
        <input
          ref={input}
          autoFocus
          type="search"
          placeholder="Search repositories (⌘ + Option + F)"
          aria-label="Search repositories"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </form>
      <div className="repo-lists">
        {foundRecent.length > 0 && (
          <>
            <h2>Recent</h2>
            {list(foundRecent)}
          </>
        )}
        <h2>
          {folder ? `In ${shorten(folder)}` : "Default folder"}
          {foundRepos && <span>{foundRepos.length}</span>}
          <button disabled={busy} onClick={onChooseFolder}>
            <Icon name="gear" size={12} /> {folder ? "Change folder" : "Choose folder"}
          </button>
        </h2>
        {!folder && (
          <p className="muted">
            Choose the folder where you keep your projects to list and search all of its repositories
            here.
          </p>
        )}
        {error && <p className="muted">{error}</p>}
        {folder && !repos && !error && <p className="muted">Looking for repositories…</p>}
        {foundRepos?.length === 0 && (
          <p className="muted">
            {search.trim() ? "No repository matches your search." : "No repositories in this folder."}
          </p>
        )}
        {foundRepos && list(foundRepos)}
      </div>
      {adding && (
        <NewRepoDialog
          kind={adding}
          folder={folder}
          onCreated={(path) => {
            setAdding(null);
            onOpen(path);
          }}
          onClose={() => setAdding(null)}
        />
      )}
    </div>
  );
}
