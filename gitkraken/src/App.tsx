import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import type { DiffSource, FileChange, Position, Repo, UndoKind, UndoStep } from "./api";
import { CommitDetailsPanel } from "./CommitDetailsPanel";
import { CommitGraph } from "./CommitGraph";
import { ConflictEditor } from "./ConflictEditor";
import { DiffView } from "./DiffView";
import type { BranchDrop } from "./dragBranch";
import { DropDialog } from "./DropDialog";
import { NewBranchDialog } from "./NewBranchDialog";
import { RebaseEditor } from "./RebaseEditor";
import { Sidebar } from "./Sidebar";
import { StashDialog } from "./StashDialog";
import { StashPanel } from "./StashPanel";
import { Toolbar } from "./Toolbar";
import { Welcome } from "./Welcome";
import { WorkingPanel } from "./WorkingPanel";

const PAGE_SIZE = 5000;
const RECENT_KEY = "recentRepos";

export type RunAction = (
  label: string,
  action: () => Promise<void>,
  undoKind?: UndoKind,
) => Promise<boolean>;
export type OpenedFile = { source: DiffSource | { kind: "conflicted" }; file: FileChange };
type Undoable = UndoStep & { label: string };

const positionOf = ({ branch, head }: Repo): Position => ({ branch, head });

// Finds the opened file again after a refresh, because its state may have changed or it may be gone.
function refreshOpenedFile(repo: Repo | null, opened: OpenedFile | null): OpenedFile | null {
  if (!repo || !opened || opened.source.kind === "commit") return opened;
  const { staged, unstaged, conflicted } = repo.status;
  const list = { staged, unstaged, untracked: unstaged, conflicted }[opened.source.kind];
  const file = list.find((candidate) => candidate.path === opened.file.path);
  if (!file) return null;
  if (list !== unstaged) return { source: opened.source, file };
  return { source: { kind: file.status === "?" ? "untracked" : "unstaged" }, file };
}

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
  const [rebaseFrom, setRebaseFrom] = useState<string | null>(null);
  const [branchDrop, setBranchDrop] = useState<BranchDrop | null>(null);
  const [stashing, setStashing] = useState(false);
  const [undoable, setUndoable] = useState<Undoable[]>([]);
  const latestLoad = useRef(0);
  const latestRepo = useRef<Repo | null>(null);
  // Set while a merge or rebase waits for conflicts, so that undo covers the whole operation.
  const unfinished = useRef<{ label: string; before: Position } | null>(null);
  const opened = useMemo(() => refreshOpenedFile(repo, openedFile), [repo, openedFile]);

  const load = useCallback(async (path: string, count: number) => {
    const id = ++latestLoad.current;
    try {
      const loaded = await api.loadRepo(path, count);
      if (id !== latestLoad.current) return null;
      latestRepo.current = loaded;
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
      setRebaseFrom(null);
      setUndoable([]);
      unfinished.current = null;
    },
    [load],
  );

  const chooseFolder = async () => {
    const path = await open({ directory: true, title: "Open a Git repository" });
    if (path) await openPath(path);
  };

  const path = repo?.path;

  const recordUndo = (label: string, kind: UndoKind | undefined, before: Position, loaded: Repo) => {
    const start = unfinished.current ?? (kind && { label, before });
    if (!start) return;
    if (loaded.operation) {
      unfinished.current = start;
      return;
    }
    const step: Undoable = {
      ...start,
      kind: unfinished.current ? "move" : kind!,
      after: positionOf(loaded),
    };
    unfinished.current = null;
    const moved = step.before.head !== step.after.head || step.before.branch !== step.after.branch;
    if (moved) setUndoable((steps) => [...steps, step]);
  };

  const run: RunAction = async (label, action, undoKind) => {
    if (!path || !latestRepo.current) return false;
    const before = positionOf(latestRepo.current);
    setBusy(label);
    setError(null);
    let succeeded = true;
    try {
      await action();
    } catch (reason) {
      succeeded = false;
      setError(String(reason));
    }
    const loaded = await load(path, limit);
    if (loaded) recordUndo(label, undoKind, before, loaded);
    setBusy(null);
    return succeeded;
  };

  const undo = async () => {
    const step = undoable.at(-1);
    if (!path || !step) return;
    const undone = await run("Undoing", () => api.undo(path, step));
    setUndoable(undone ? undoable.slice(0, -1) : []);
  };

  const push = async () => {
    if (path && (await run("Pushing", () => api.push(path)))) setUndoable([]);
  };

  useEffect(() => {
    if (!path || busy) return;
    const refresh = () => void load(path, limit);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [path, limit, busy, load]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenedFile((file) => (file?.source.kind === "conflicted" ? file : null));
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, []);

  const select = (hash: string | null) => {
    setSelected(hash);
    setOpenedFile(null);
    setRebaseFrom(null);
  };

  const openFile = (file: OpenedFile | null) => {
    setOpenedFile(file);
    setRebaseFrom(null);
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

  const selectedStash = repo.stashes.find((stash) => stash.hash === selected);

  return (
    <div className="app">
      <Toolbar
        repo={repo}
        busy={busy}
        run={run}
        undoLabel={undoable.at(-1)?.label}
        onUndo={undo}
        onPush={push}
        onOpen={chooseFolder}
        onNewBranch={() => setBranchStart({ hash: null })}
        onStash={() => setStashing(true)}
      />
      {errorBanner}
      <main className="workspace">
        <Sidebar
          repo={repo}
          busy={busy !== null}
          selected={selected}
          run={run}
          onSelect={select}
          onDropBranch={setBranchDrop}
        />
        <section className="center">
          {rebaseFrom ? (
            <RebaseEditor
              repoPath={repo.path}
              hash={rebaseFrom}
              busy={busy !== null}
              run={run}
              onClose={() => setRebaseFrom(null)}
            />
          ) : opened?.source.kind === "conflicted" ? (
            <ConflictEditor
              key={opened.file.path}
              repoPath={repo.path}
              path={opened.file.path}
              busy={busy !== null}
              run={run}
              onClose={() => setOpenedFile(null)}
            />
          ) : opened ? (
            <DiffView
              repo={repo}
              source={opened.source}
              file={opened.file}
              busy={busy !== null}
              run={run}
              onClose={() => setOpenedFile(null)}
            />
          ) : (
            <CommitGraph
              repo={repo}
              selected={selected}
              busy={busy !== null}
              onSelect={select}
              onLoadMore={loadMore}
              onDropBranch={setBranchDrop}
            />
          )}
        </section>
        {selectedStash ? (
          <StashPanel
            key={selectedStash.hash}
            repoPath={repo.path}
            stash={selectedStash}
            busy={busy !== null}
            openedFile={opened}
            run={run}
            onOpenFile={openFile}
            onClose={() => select(null)}
          />
        ) : selected ? (
          <CommitDetailsPanel
            repoPath={repo.path}
            hash={selected}
            openedFile={opened}
            canRebase={repo.operation === null && repo.branch !== null && busy === null}
            onOpenFile={openFile}
            onSelect={select}
            onRebase={() => {
              setOpenedFile(null);
              setRebaseFrom(selected);
            }}
            onNewBranch={() => setBranchStart({ hash: selected })}
          />
        ) : (
          <WorkingPanel
            key={repo.path}
            repo={repo}
            busy={busy !== null}
            openedFile={opened}
            run={run}
            onOpenFile={openFile}
          />
        )}
      </main>
      {stashing && (
        <StashDialog repoPath={repo.path} run={run} onClose={() => setStashing(false)} />
      )}
      {branchDrop && (
        <DropDialog
          repo={repo}
          drop={branchDrop}
          run={run}
          onClose={() => setBranchDrop(null)}
        />
      )}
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
