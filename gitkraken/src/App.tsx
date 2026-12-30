import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "./api";
import type { DiffSource, FileChange, Repo } from "./api";
import { CommitDetailsPanel } from "./CommitDetailsPanel";
import { CommitGraph } from "./CommitGraph";
import { DiffView } from "./DiffView";
import { NewBranchDialog } from "./NewBranchDialog";
import { Sidebar } from "./Sidebar";
import { Toolbar } from "./Toolbar";
import { Welcome } from "./Welcome";
import { WorkingPanel } from "./WorkingPanel";

const PAGE_SIZE = 5000;
const RECENT_KEY = "recentRepos";

export type RunAction = (label: string, action: () => Promise<void>) => Promise<boolean>;
export type OpenedFile = { source: DiffSource; file: FileChange };

function readRecent(): string[] {
  return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
}

function remember(path: string) {
  const recent = [path, ...readRecent().filter((other) => other !== path)].slice(0, 8);
  localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
}

export function App() {
  const [repo, setRepo] = useState<Repo | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<string | null>(null);
  const [openedFile, setOpenedFile] = useState<OpenedFile | null>(null);
  const [branchStart, setBranchStart] = useState<{ hash: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latestLoad = useRef(0);

  const load = useCallback(async (path: string, count: number) => {
    const id = ++latestLoad.current;
    try {
      const loaded = await api.loadRepo(path, count);
      if (id !== latestLoad.current) return null;
      setRepo(loaded);
      return loaded;
    } catch (reason) {
      if (id === latestLoad.current) setError(String(reason));
      return null;
    }
  }, []);

  const openPath = useCallback(
    async (path: string) => {
      setBusy("Opening");
      setError(null);
      const loaded = await load(path, PAGE_SIZE);
      setBusy(null);
      if (!loaded) return;
      remember(loaded.path);
      setLimit(PAGE_SIZE);
      setSelected(null);
      setOpenedFile(null);
    },
    [load],
  );

  const chooseFolder = async () => {
    const path = await open({ directory: true, title: "Open a Git repository" });
    if (path) await openPath(path);
  };

  const path = repo?.path;

  const run: RunAction = async (label, action) => {
    if (!path) return false;
    setBusy(label);
    setError(null);
    let succeeded = true;
    try {
      await action();
    } catch (reason) {
      succeeded = false;
      setError(String(reason));
    }
    await load(path, limit);
    setBusy(null);
    return succeeded;
  };

  useEffect(() => {
    if (!path || busy) return;
    const refresh = () => void load(path, limit);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [path, limit, busy, load]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenedFile(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, []);

  const select = (hash: string | null) => {
    setSelected(hash);
    setOpenedFile(null);
  };

  const loadMore = async () => {
    if (!path) return;
    const next = limit + PAGE_SIZE;
    setBusy("Loading history");
    if (await load(path, next)) setLimit(next);
    setBusy(null);
  };

  const errorBanner = error && (
    <div className="error" role="alert">
      <pre>{error}</pre>
      <button onClick={() => setError(null)}>Dismiss</button>
    </div>
  );

  if (!repo) {
    return (
      <>
        {errorBanner}
        <Welcome recent={readRecent()} busy={busy !== null} onChoose={chooseFolder} onOpen={openPath} />
      </>
    );
  }

  return (
    <div className="app">
      <Toolbar
        repo={repo}
        busy={busy}
        run={run}
        onOpen={chooseFolder}
        onNewBranch={() => setBranchStart({ hash: null })}
      />
      {errorBanner}
      <main className="workspace">
        <Sidebar repo={repo} busy={busy !== null} selected={selected} run={run} onSelect={select} />
        <section className="center">
          {openedFile ? (
            <DiffView repo={repo} opened={openedFile} onClose={() => setOpenedFile(null)} />
          ) : (
            <CommitGraph
              repo={repo}
              selected={selected}
              busy={busy !== null}
              onSelect={select}
              onLoadMore={loadMore}
            />
          )}
        </section>
        {selected ? (
          <CommitDetailsPanel
            repoPath={repo.path}
            hash={selected}
            openedFile={openedFile}
            onOpenFile={setOpenedFile}
            onSelect={select}
            onNewBranch={() => setBranchStart({ hash: selected })}
          />
        ) : (
          <WorkingPanel
            key={repo.path}
            repo={repo}
            busy={busy !== null}
            openedFile={openedFile}
            run={run}
            onOpenFile={setOpenedFile}
          />
        )}
      </main>
      {branchStart && (
        <NewBranchDialog
          repo={repo}
          start={branchStart.hash}
          run={run}
          onClose={() => setBranchStart(null)}
        />
      )}
    </div>
  );
}
