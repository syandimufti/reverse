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
import { WorkingPanel } from "./WorkingPanel";

const PAGE_SIZE = 5000;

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

type Props = {
  path: string;
  active: boolean;
  onOpenAnother: () => void;
  onClose: () => void;
};

export function RepoView({ path, active, onOpenAnother, onClose }: Props) {
  const [repo, setRepo] = useState<Repo | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<string | null>(null);
  const [openedFile, setOpenedFile] = useState<OpenedFile | null>(null);
  const [branchStart, setBranchStart] = useState<{ hash: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rebaseFrom, setRebaseFrom] = useState<string | null>(null);
  const [branchDrop, setBranchDrop] = useState<BranchDrop | null>(null);
  const [message, setMessage] = useState("");
  const [stashing, setStashing] = useState(false);
  const [undoable, setUndoable] = useState<Undoable[]>([]);
  const latestLoad = useRef(0);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const limitRef = useRef(limit);
  limitRef.current = limit;
  const latestRepo = useRef<Repo | null>(null);
  // Set while a merge or rebase waits for conflicts, so that undo covers the whole operation.
  const unfinished = useRef<{ label: string; before: Position } | null>(null);
  const opened = useMemo(() => refreshOpenedFile(repo, openedFile), [repo, openedFile]);

  const load = useCallback(
    async (count: number) => {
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
    },
    [path],
  );

  const recordUndo = (
    label: string,
    kind: UndoKind | undefined,
    before: Position,
    loaded: Repo,
  ) => {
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
    if (!latestRepo.current) return false;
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
    const loaded = await load(limit);
    if (loaded) recordUndo(label, undoKind, before, loaded);
    setBusy(null);
    return succeeded;
  };

  const undo = async () => {
    const step = undoable.at(-1);
    if (!step) return;
    const undone = await run("Undoing", () => api.undo(path, step));
    setUndoable(undone ? undoable.slice(0, -1) : []);
  };

  const push = async () => {
    if (await run("Pushing", () => api.push(path))) setUndoable([]);
  };

  useEffect(() => {
    if (!active || busy) return;
    const refresh = () => void load(limit);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [active, limit, busy, load]);

  // Loads the repository on first use, and again whenever its tab comes back to the front.
  useEffect(() => {
    if (active && !busyRef.current) void load(limitRef.current);
  }, [active, load]);

  useEffect(() => {
    if (!active) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenedFile((file) => (file?.source.kind === "conflicted" ? file : null));
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [active]);

  const mergeMessage = repo?.operation?.kind === "merge" ? repo.operation.message : null;
  useEffect(() => {
    if (mergeMessage) setMessage(mergeMessage);
  }, [mergeMessage]);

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
    const next = limit + PAGE_SIZE;
    setBusy("Loading history");
    if (await load(next)) setLimit(next);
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
      <div className="app" inert={!active}>
        <div className="empty">
          <p>{error ?? "Opening repository…"}</p>
          {error && (
            <div className="commit-actions">
              <button
                onClick={() => {
                  setError(null);
                  void load(limit);
                }}
              >
                Try again
              </button>
              <button onClick={onClose}>Close tab</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const selectedStash = repo.stashes.find((stash) => stash.hash === selected);

  return (
    <div className="app" inert={!active}>
      <Toolbar
        repo={repo}
        busy={busy}
        run={run}
        undoLabel={undoable.at(-1)?.label}
        onUndo={undo}
        onPush={push}
        onOpen={onOpenAnother}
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
            repo={repo}
            busy={busy !== null}
            openedFile={opened}
            run={run}
            onOpenFile={openFile}
            message={message}
            onMessage={setMessage}
          />
        )}
      </main>
      {stashing && (
        <StashDialog repoPath={repo.path} run={run} onClose={() => setStashing(false)} />
      )}
      {branchDrop && (
        <DropDialog repo={repo} drop={branchDrop} run={run} onClose={() => setBranchDrop(null)} />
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
