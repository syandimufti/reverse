import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import * as api from "./api";
import type {
  DiffSource,
  FileChange,
  LoadOptions,
  Position,
  RebaseRange,
  Repo,
  UndoKind,
  UndoStep,
  Worktree,
} from "./api";
import { CommitDetailsPanel } from "./CommitDetailsPanel";
import { CommitGraph, type Column, type Widths } from "./CommitGraph";
import { checkOut, commitMenu, holderOf } from "./commitMenu";
import { ConfirmDialog, type Confirmation } from "./ConfirmDialog";
import { ConflictEditor } from "./ConflictEditor";
import { ConflictPanel } from "./ConflictPanel";
import { conflictSummary } from "./conflictText";
import { showMenu } from "./contextMenu";
import { DiscardDialog, type BlockedSwitch } from "./DiscardDialog";
import { DragLayer, type Dragged } from "./DragLayer";
import { dropMenu } from "./dropMenu";
import { FileView } from "./FileView";
import logo from "./logo.png";
import { labelsOf, refName, type Label } from "./labels";
import { NewBranchDialog } from "./NewBranchDialog";
import { RebaseEditor } from "./RebaseEditor";
import { SharedBranchDialog, type SharedChoice } from "./SharedBranchDialog";
import { ResizeHandle } from "./ResizeHandle";
import { Sidebar } from "./Sidebar";
import { StashDialog } from "./StashDialog";
import { StashPanel } from "./StashPanel";
import { TagDialog } from "./TagDialog";
import { Toast } from "./Toast";
import { Toolbar } from "./Toolbar";
import { WorkingPanel } from "./WorkingPanel";

const PAGE_SIZE = 5000;
const TOAST_TIME = 3000;
const DEFAULT_PANELS = { sidebar: 240, details: 360 };
const MIN_PANELS = { sidebar: 160, details: 280 };
const MIN_CENTER = 360;
const BLOCKED_BY_CHANGES = /would be overwritten by checkout/;
const FIRST_PAGE: LoadOptions = { limit: PAGE_SIZE, solo: [], pinned: null };

export type RunAction = (
  label: string,
  action: () => Promise<void>,
  undoKind?: UndoKind,
  /** The same action, but without keeping uncommitted changes. Offered when they block it. */
  discarding?: () => Promise<void>,
) => Promise<boolean>;
/** The side panels that the user resized. */
export type PanelWidths = { sidebar?: number; details?: number };
export type SwitchTo = (branch: string) => Promise<boolean>;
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
  recent: string[];
  columns: Column[];
  widths: Widths;
  panelWidths: PanelWidths;
  sidebarOpen: boolean;
  onColumns: (columns: Column[]) => void;
  onWidths: (widths: Widths) => void;
  onPanelWidths: (widths: PanelWidths) => void;
  onSidebar: (open: boolean) => void;
  onChoose: () => void;
  onOpen: (path: string) => void;
  onClose: () => void;
};

export function RepoView({
  path,
  active,
  recent,
  columns,
  widths,
  panelWidths,
  sidebarOpen,
  onColumns,
  onWidths,
  onPanelWidths,
  onSidebar,
  onChoose,
  onOpen,
  onClose,
}: Props) {
  const [repo, setRepo] = useState<Repo | null>(null);
  const [options, setOptions] = useState(FIRST_PAGE);
  const [selected, setSelected] = useState<string | null>(null);
  const [openedFile, setOpenedFile] = useState<OpenedFile | null>(null);
  const [branchStart, setBranchStart] = useState<{ hash: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const [sharing, setSharing] = useState<{
    worktree: Worktree;
    onChoose: (choice: SharedChoice) => void;
  } | null>(null);
  // Saved when the drag ends, so that the other tabs do not render on every move.
  const [resized, setResized] = useState<PanelWidths | null>(null);
  const center = useRef<HTMLElement>(null);
  const [blocked, setBlocked] = useState<BlockedSwitch | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [checkedOut, setCheckedOut] = useState<Position | null>(null);
  const [rebaseRange, setRebaseRange] = useState<RebaseRange | null>(null);
  const [tagging, setTagging] = useState<{ hash: string; annotated: boolean } | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [message, setMessage] = useState("");
  const [stashing, setStashing] = useState(false);
  const [undoable, setUndoable] = useState<Undoable[]>([]);
  const [redoable, setRedoable] = useState<Undoable[]>([]);
  const latestLoad = useRef(0);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const latestRepo = useRef<Repo | null>(null);
  // Set while a merge or rebase waits for conflicts, so that undo covers the whole operation.
  const unfinished = useRef<{ label: string; before: Position } | null>(null);
  const opened = useMemo(() => refreshOpenedFile(repo, openedFile), [repo, openedFile]);
  const labels = useMemo(() => (repo ? labelsOf(repo) : []), [repo]);

  const load = useCallback(
    async (wanted: LoadOptions) => {
      const id = ++latestLoad.current;
      try {
        const loaded = await api.loadRepo(path, wanted);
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
    if (!moved) return;
    setUndoable((steps) => [...steps, step]);
    setRedoable([]);
  };

  const run: RunAction = async (label, action, undoKind, discarding) => {
    if (!latestRepo.current) return false;
    const before = positionOf(latestRepo.current);
    const { operation, status } = latestRepo.current;
    const isCheckout = undoKind === "switch" || undoKind === "createBranch";
    setBusy(label);
    setCheckingOut(isCheckout);
    setError(null);
    setStopped(null);
    let succeeded = true;
    try {
      await action();
    } catch (reason) {
      succeeded = false;
      const message = String(reason);
      if (discarding && BLOCKED_BY_CHANGES.test(message)) {
        setBusy(null);
        setCheckingOut(false);
        const discard = await new Promise<boolean>((onChoose) =>
          setBlocked({ error: message, onChoose }),
        );
        setBlocked(null);
        return discard ? run(label, discarding, undoKind) : false;
      }
      setError(message);
    }
    const loaded = await load(options);
    if (loaded) recordUndo(label, undoKind, before, loaded);
    if (succeeded && loaded && isCheckout) setCheckedOut(positionOf(loaded));
    if (!succeeded && loaded) {
      const hasNewConflicts =
        status.conflicted.length === 0 && loaded.status.conflicted.length > 0;
      if (hasNewConflicts) {
        setError(null);
        setCheckedOut(null);
        setStopped(conflictSummary(loaded));
      }
      // The steps to finish or abort a stopped action are in the working changes panel.
      if (hasNewConflicts || (!operation && loaded.operation)) select(null);
    }
    setBusy(null);
    setCheckingOut(false);
    return succeeded;
  };

  const undo = async () => {
    const step = undoable.at(-1);
    if (!step) return;
    const undone = await run("Undoing", () => api.undo(path, step));
    setUndoable(undone ? undoable.slice(0, -1) : []);
    if (undone) setRedoable([...redoable, step]);
  };

  const redo = async () => {
    const step = redoable.at(-1);
    if (!step) return;
    const redone = await run("Redoing", () => api.redo(path, step));
    setRedoable(redone ? redoable.slice(0, -1) : []);
    if (redone) setUndoable([...undoable, step]);
  };

  useEffect(() => {
    if (!checkedOut) return;
    const timer = setTimeout(() => setCheckedOut(null), TOAST_TIME);
    return () => clearTimeout(timer);
  }, [checkedOut]);

  const endDrag = useCallback(() => setDragged(null), []);

  const push = async (action: () => Promise<void>) => {
    if (await run("Pushing", action)) {
      setUndoable([]);
      setRedoable([]);
    }
  };

  useEffect(() => {
    if (!active || busy) return;
    const refresh = () => void load(options);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [active, options, busy, load]);

  // Loads the repository on first use, and again whenever its tab comes back to the front.
  useEffect(() => {
    if (active && !busyRef.current) void load(optionsRef.current);
  }, [active, load]);

  useEffect(() => {
    if (!active) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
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
    setRebaseRange(null);
  };

  const openNextConflict = () => {
    const left = latestRepo.current?.status.conflicted ?? [];
    const next = left.find((file) => file.path > opened!.file.path) ?? left[0];
    openFile(next ? { source: { kind: "conflicted" }, file: next } : null);
  };

  const openFile = (file: OpenedFile | null) => {
    setOpenedFile(file);
    setRebaseRange(null);
  };

  const changeOptions = async (changes: Partial<LoadOptions>) => {
    const next = { ...options, ...changes };
    setBusy("Loading history");
    if (await load(next)) setOptions(next);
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
                  void load(options);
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

  const switchTo: SwitchTo = async (branch) => {
    const holder = holderOf(repo, branch);
    if (!holder) {
      return run(
        `Switching to ${branch}`,
        () => api.switchBranch(path, branch),
        "switch",
        () => api.forceSwitch(path, { kind: "branch", name: branch, shared: false }),
      );
    }
    const choice = await new Promise<SharedChoice>((onChoose) =>
      setSharing({ worktree: holder, onChoose }),
    );
    setSharing(null);
    if (choice === "open") onOpen(holder.path);
    if (choice !== "switch") return false;
    return run(
      `Switching to ${branch}`,
      () => api.shareBranch(path, branch),
      "switch",
      () => api.forceSwitch(path, { kind: "branch", name: branch, shared: true }),
    );
  };

  const panels = { ...DEFAULT_PANELS, ...(resized ?? panelWidths) };
  const savePanels = (next: PanelWidths) => {
    onPanelWidths(next);
    setResized(null);
  };
  const panelHandle = (panel: keyof PanelWidths, label: string, edge: "left" | "right") => (
    <ResizeHandle
      label={label}
      width={panels[panel]}
      min={MIN_PANELS[panel]}
      max={() => panels[panel] + center.current!.offsetWidth - MIN_CENTER}
      edge={edge}
      onResize={(width) => setResized({ ...panelWidths, [panel]: width })}
      onDone={(width) => savePanels({ ...panelWidths, [panel]: width })}
      onReset={() => {
        const { [panel]: _, ...others } = panelWidths;
        savePanels(others);
      }}
    />
  );

  const deleteStash = (hash: string, name: string) =>
    setConfirmation({
      title: "Delete this stash?",
      detail: `${name}. The changes in it will be lost. Undo can't bring them back.`,
      action: "Delete stash",
      onConfirm: () => run("Deleting stash", () => api.deleteStash(repo.path, hash)),
    });

  const openMenu = (hash: string, menuLabels: Label[]) => {
    if (busy) return;
    const stash = repo.stashes.find((candidate) => candidate.hash === hash);
    if (stash) {
      void showMenu([
        {
          text: "Apply stash",
          action: () => run("Applying stash", () => api.applyStash(repo.path, hash)),
        },
        {
          text: "Pop stash",
          action: () => run("Popping stash", () => api.popStash(repo.path, hash)),
        },
        { text: "Delete stash", action: () => deleteStash(hash, stash.name) },
      ]);
      return;
    }
    void showMenu(
      commitMenu(repo, hash, menuLabels, {
        run,
        switchTo,
        confirm: setConfirmation,
        newBranch: (start) => setBranchStart({ hash: start }),
        newTag: (target, annotated) => setTagging({ hash: target, annotated }),
        rebase: startRebase,
        open: onOpen,
        solo,
        onSolo: (next) => changeOptions({ solo: next }),
        pinned: options.pinned,
        onPin: (pinned) => changeOptions({ pinned }),
      }),
    );
  };

  const startRebase = (range: RebaseRange) => {
    setOpenedFile(null);
    setRebaseRange(range);
  };

  const dropOn = (target: Label) => {
    if (!dragged) return;
    const items = dropMenu(repo, dragged, target, {
      run,
      switchTo,
      confirm: setConfirmation,
      rebase: startRebase,
      push: (branch, remoteBranch) => push(() => api.pushTo(path, branch, remoteBranch)),
    });
    if (items.length > 0) void showMenu(items);
  };

  const openWorktreeMenu = (worktree: Worktree) => {
    if (busy) return;
    void showMenu([
      { text: "Open in a tab", enabled: !worktree.isMissing, action: () => onOpen(worktree.path) },
      {
        text: "Copy path",
        action: () => run("Copying", () => api.copyText(worktree.path)),
      },
      {
        text: "Remove worktree",
        enabled: worktree !== repo.worktrees[0] && worktree.path !== repo.path,
        action: () =>
          setConfirmation({
            title: "Remove this worktree?",
            detail: `This deletes the folder ${worktree.path}, including files that Git ignores. Its branch and commits stay. Git refuses if there are uncommitted changes.`,
            action: "Remove worktree",
            onConfirm: () =>
              run("Removing worktree", () => api.removeWorktree(repo.path, worktree.path)),
          }),
      },
    ]);
  };

  const needsResolving = repo.operation !== null || repo.status.conflicted.length > 0;
  const knownRefs = new Set(labels.map(refName));
  const solo = options.solo.filter((name) => knownRefs.has(name));
  const selectedStash = repo.stashes.find((stash) => stash.hash === selected);

  return (
    <div className="app" inert={!active}>
      <Toolbar
        repo={repo}
        busy={busy}
        run={run}
        switchTo={switchTo}
        undoLabel={undoable.at(-1)?.label}
        redoLabel={redoable.at(-1)?.label}
        recent={recent}
        onUndo={undo}
        onRedo={redo}
        onPush={() => push(() => api.push(path))}
        onChoose={onChoose}
        onOpen={onOpen}
        onNewBranch={() => setBranchStart({ hash: null })}
        onStash={() => setStashing(true)}
      />
      {errorBanner}
      {solo.length > 0 && (
        <div className="solo-bar">
          Showing only {solo.map((name) => name.split("/").slice(2).join("/")).join(", ")}
          <button disabled={busy !== null} onClick={() => changeOptions({ solo: [] })}>
            Show everything
          </button>
        </div>
      )}
      {stopped && (
        <Toast kind="warning" title="Conflicts to resolve" onClose={() => setStopped(null)}>
          {stopped}. Open each file on the right to choose what to keep.
        </Toast>
      )}
      {checkedOut && (
        <Toast kind="success" title="Checkout successful" onClose={() => setCheckedOut(null)}>
          {checkedOut.branch ?? `Commit ${checkedOut.head?.slice(0, 7)}`}
        </Toast>
      )}
      {selected && repo.status.conflicted.length > 0 && (
        <div className="solo-bar">
          {conflictSummary(repo)}
          <button onClick={() => select(null)}>View conflicts</button>
        </div>
      )}
      <main
        className={`workspace${sidebarOpen ? "" : " collapsed"}${opened?.source.kind === "conflicted" ? " resolving" : ""}`}
        style={
          {
            "--sidebar": `${panels.sidebar}px`,
            "--details": `${panels.details}px`,
          } as CSSProperties
        }
      >
        <Sidebar
          repo={repo}
          selected={selected}
          open={sidebarOpen}
          active={active}
          onOpen={onSidebar}
          onSelect={select}
          onCheckOut={(label) => !busy && checkOut(repo, label, { run, switchTo })}
          onDrag={(item) => !busy && setDragged(item)}
          onDrop={dropOn}
          onMenu={openMenu}
          onOpenWorktree={onOpen}
          onWorktreeMenu={openWorktreeMenu}
        />
        {checkingOut && (
          <div className="checking-out" role="status">
            <img src={logo} alt="" width="64" height="64" />
            <strong>Checking out branch</strong>
          </div>
        )}
        <section className="center" ref={center}>
          {sidebarOpen && panelHandle("sidebar", "branch list", "right")}
          {panelHandle("details", "details", "left")}
          {rebaseRange ? (
            <RebaseEditor
              repoPath={repo.path}
              range={rebaseRange}
              busy={busy !== null}
              run={run}
              onClose={() => setRebaseRange(null)}
            />
          ) : opened?.source.kind === "conflicted" ? (
            <ConflictEditor
              key={opened.file.path}
              repo={repo}
              path={opened.file.path}
              busy={busy !== null}
              run={run}
              onResolved={openNextConflict}
              onClose={() => setOpenedFile(null)}
            />
          ) : opened ? (
            <FileView
              repo={repo}
              source={opened.source}
              file={opened.file}
              busy={busy !== null}
              run={run}
              onSelect={select}
              onOpenVersion={({ hash, file }) => {
                select(hash);
                openFile({ source: { kind: "commit", hash }, file });
              }}
              onClose={() => setOpenedFile(null)}
            />
          ) : (
            <CommitGraph
              repo={repo}
              labels={labels}
              selected={selected}
              busy={busy !== null}
              columns={columns}
              widths={widths}
              onColumns={onColumns}
              onWidths={onWidths}
              onSelect={select}
              onLoadMore={() => changeOptions({ limit: options.limit + PAGE_SIZE })}
              onDrag={(item) => !busy && setDragged(item)}
          onDrop={dropOn}
              onMenu={openMenu}
              onCheckOut={(label) => !busy && checkOut(repo, label, { run, switchTo })}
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
            onDelete={() => deleteStash(selectedStash.hash, selectedStash.name)}
            onClose={() => select(null)}
          />
        ) : selected ? (
          <CommitDetailsPanel
            repoPath={repo.path}
            hash={selected}
            openedFile={opened}
            onOpenFile={openFile}
            onSelect={select}
          />
        ) : needsResolving ? (
          <ConflictPanel
            repo={repo}
            busy={busy !== null}
            openedFile={opened}
            run={run}
            onOpenFile={openFile}
            onConfirm={setConfirmation}
            message={message}
            onMessage={setMessage}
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
      {dragged && <DragLayer dragged={dragged} onEnd={endDrag} />}
      {sharing && (
        <SharedBranchDialog worktree={sharing.worktree} onChoose={sharing.onChoose} />
      )}
      {blocked && <DiscardDialog {...blocked} />}
      {confirmation && (
        <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
      )}
      {tagging && (
        <TagDialog
          repoPath={repo.path}
          hash={tagging.hash}
          annotated={tagging.annotated}
          run={run}
          onClose={() => setTagging(null)}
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
