import { Channel, invoke } from "@tauri-apps/api/core";

export type Edge = { from: number; via: number; to: number; color: number };

export type Commit = {
  hash: string;
  parents: string[];
  author: string;
  email: string;
  timestamp: number;
  subject: string;
  preview: string;
  isStash: boolean;
  graph: { lane: number; color: number; edges: Edge[] };
};

export type Branch = { name: string; hash: string; upstream: string | null; track: string };
export type Ref = { name: string; hash: string };
export type Stash = Ref & { parents: string[] };
export type Worktree = { path: string; branch: string | null; isMissing: boolean };
export type FileChange = { path: string; originalPath: string | null; status: string };

export type Operation =
  | { kind: "merge"; message: string; commit: string }
  | { kind: "rebase"; branch: string; onto: string; commit: string | null }
  | { kind: "cherryPick" | "revert"; commit: string };

export type LoadOptions = { limit: number; solo: string[]; pinned: string | null };

export type Repo = {
  path: string;
  branch: string | null;
  head: string | null;
  commits: Commit[];
  hasMore: boolean;
  branches: Branch[];
  remotes: string[];
  remoteBranches: Ref[];
  tags: Ref[];
  stashes: Stash[];
  worktrees: Worktree[];
  status: { staged: FileChange[]; unstaged: FileChange[]; conflicted: FileChange[] };
  operation: Operation | null;
};

export type CommitDetails = {
  hash: string;
  parents: string[];
  author: string;
  email: string;
  timestamp: number;
  committer: string;
  committerEmail: string;
  commitTimestamp: number;
  message: string;
  files: FileChange[];
};

export type DiffSource =
  | { kind: "commit"; hash: string }
  | { kind: "staged" | "unstaged" | "untracked" };

export type DiffOptions = { ignoreWhitespace: boolean; wholeFile: boolean };

export type FileText = { text: string | null; fingerprint: string };
export type BlameLine = {
  hash: string;
  author: string;
  timestamp: number;
  subject: string;
  text: string;
};
export type FileVersion = {
  hash: string;
  author: string;
  email: string;
  timestamp: number;
  subject: string;
  file: FileChange;
};

export type DiffLine = {
  kind: "context" | "added" | "removed" | "note";
  old: number | null;
  new: number | null;
  text: string;
};

export type Diff = {
  binary: boolean;
  truncated: boolean;
  fingerprint: string;
  hunks: { header: string; lines: DiffLine[] }[];
};

export type LineRef = { hunk: number; line: number };

export type Section =
  | { kind: "text"; text: string }
  | { kind: "conflict"; current: string; base: string | null; incoming: string };

export type ConflictedFile = {
  inCurrent: boolean;
  inIncoming: boolean;
  text: {
    sections: Section[];
    currentLabel: string;
    incomingLabel: string;
    fingerprint: string;
  } | null;
};

export type Side = "current" | "incoming";

export type RebaseRange = { kind: "from"; hash: string } | { kind: "onto"; name: string };
export type RebasePlan = {
  commits: { hash: string; author: string; message: string }[];
  published: boolean;
};
export type RebaseAction = "pick" | "squash" | "fixup" | "drop";
export type RebaseStep = { hash: string; action: RebaseAction; message: string };

export type Position = { branch: string | null; head: string | null };
export type UndoKind = "commit" | "move" | "softReset" | "mixedReset" | "switch" | "createBranch";
export type UndoStep = { kind: UndoKind; before: Position; after: Position };

export type PullMode = "configured" | "fastForwardOnly" | "rebase";
export type ResetMode = "soft" | "mixed" | "hard";
export type SwitchTarget =
  | { kind: "branch"; name: string; shared: boolean }
  | { kind: "remoteBranch"; name: string }
  | { kind: "commit"; hash: string };

export type WorktreeSource =
  | { kind: "branch" | "remoteBranch"; name: string }
  | { kind: "commit"; hash: string };

export const findRepos = (folder: string) => invoke<string[]>("find_repos", { folder });
export const cloneRepo = (
  url: string,
  parent: string,
  name: string,
  onProgress: (line: string) => void,
) => invoke<string>("clone_repo", { url, parent, name, onProgress: new Channel(onProgress) });
export const stopClone = () => invoke<void>("stop_clone");
export const createRepo = (parent: string, name: string) =>
  invoke<string>("create_repo", { parent, name });
export const findRoot = (path: string) => invoke<string>("find_root", { path });
export const loadRepo = (repo: string, options: LoadOptions) =>
  invoke<Repo>("load_repo", { repo, options });
export const commitDetails = (repo: string, hash: string) =>
  invoke<CommitDetails>("commit_details", { repo, hash });
export const fileDiff = (
  repo: string,
  source: DiffSource,
  file: FileChange,
  options: DiffOptions,
) =>
  invoke<Diff>("file_diff", {
    repo,
    source,
    path: file.path,
    originalPath: file.originalPath,
    options,
  });
export const stage = (repo: string, paths: string[]) => invoke<void>("stage", { repo, paths });
export const unstage = (repo: string, paths: string[]) => invoke<void>("unstage", { repo, paths });
export const commit = (repo: string, message: string) => invoke<void>("commit", { repo, message });
export const createBranch = (repo: string, name: string, start: string | null) =>
  invoke<void>("create_branch", { repo, name, start });
export const shareBranch = (repo: string, name: string) =>
  invoke<void>("share_branch", { repo, name });
export const switchBranch = (repo: string, name: string) =>
  invoke<void>("switch_branch", { repo, name });
/** Throws away uncommitted changes. */
export const forceSwitch = (repo: string, target: SwitchTarget) =>
  invoke<void>("force_switch", { repo, target });
export const trackBranch = (repo: string, name: string) =>
  invoke<void>("track_branch", { repo, name });
export const fastForward = (repo: string, name: string) =>
  invoke<void>("fast_forward", { repo, name });
export const merge = (repo: string, name: string) => invoke<void>("merge", { repo, name });
export const fetchAll = (repo: string) => invoke<void>("fetch", { repo });
export const pull = (repo: string, mode: PullMode) => invoke<void>("pull", { repo, mode });
export const push = (repo: string) => invoke<void>("push", { repo });
export const pushTo = (repo: string, branch: string, remoteBranch: string) =>
  invoke<void>("push_to", { repo, branch, remoteBranch });
export const loadConflict = (repo: string, path: string) =>
  invoke<ConflictedFile>("load_conflict", { repo, path });
export const saveConflict = (
  repo: string,
  path: string,
  fingerprint: string,
  resolutions: string[],
) => invoke<void>("save_conflict", { repo, path, fingerprint, resolutions });
export const takeSide = (repo: string, path: string, side: Side) =>
  invoke<void>("take_side", { repo, path, side });
export const applyLines = (
  repo: string,
  source: DiffSource,
  path: string,
  fingerprint: string,
  selection: LineRef[],
) => invoke<void>("apply_lines", { repo, source, path, fingerprint, selection });
export const planRebase = (repo: string, range: RebaseRange) =>
  invoke<RebasePlan>("plan_rebase", { repo, range });
export const startRebase = (repo: string, range: RebaseRange, steps: RebaseStep[]) =>
  invoke<void>("start_rebase", { repo, range, steps });
export const rebaseOnto = (repo: string, name: string) =>
  invoke<void>("rebase_onto", { repo, name });
export const continueOperation = (repo: string) => invoke<void>("continue_operation", { repo });
export const skipOperation = (repo: string) => invoke<void>("skip_operation", { repo });
export const abortOperation = (repo: string) => invoke<void>("abort_operation", { repo });
export const undo = (repo: string, step: UndoStep) => invoke<void>("undo", { repo, step });
export const redo = (repo: string, step: UndoStep) => invoke<void>("redo", { repo, step });
export const markResolved = (repo: string, paths: string[]) =>
  invoke<void>("mark_resolved", { repo, paths });
export const saveStash = (repo: string, message: string, includeUntracked: boolean) =>
  invoke<void>("save_stash", { repo, message, includeUntracked });
export const applyStash = (repo: string, hash: string) =>
  invoke<void>("apply_stash", { repo, hash });
export const popStash = (repo: string, hash: string) => invoke<void>("pop_stash", { repo, hash });
export const deleteStash = (repo: string, hash: string) =>
  invoke<void>("delete_stash", { repo, hash });
export const openPullRequest = (repo: string) => invoke<void>("open_pull_request", { repo });
export const revertHunk = (
  repo: string,
  hash: string,
  path: string,
  fingerprint: string,
  hunk: number,
) => invoke<void>("revert_hunk", { repo, hash, path, fingerprint, hunk });
export const checkoutCommit = (repo: string, hash: string) =>
  invoke<void>("checkout_commit", { repo, hash });
export const cherryPick = (repo: string, hash: string) =>
  invoke<void>("cherry_pick", { repo, hash });
export const revertCommit = (repo: string, hash: string) =>
  invoke<void>("revert_commit", { repo, hash });
export const resetBranch = (repo: string, hash: string, mode: ResetMode) =>
  invoke<void>("reset_branch", { repo, hash, mode });
export const deleteBranch = (repo: string, name: string) =>
  invoke<void>("delete_branch", { repo, name });
export const deleteRemoteBranch = (repo: string, name: string) =>
  invoke<void>("delete_remote_branch", { repo, name });
export const createTag = (repo: string, name: string, hash: string, message: string | null) =>
  invoke<void>("create_tag", { repo, name, hash, message });
export const deleteTag = (repo: string, name: string) => invoke<void>("delete_tag", { repo, name });
export const createPatch = (repo: string, hash: string, destination: string) =>
  invoke<void>("create_patch", { repo, hash, destination });
export const createWorktree = (repo: string, path: string, source: WorktreeSource) =>
  invoke<void>("create_worktree", { repo, path, source });
export const removeWorktree = (repo: string, path: string) =>
  invoke<void>("remove_worktree", { repo, path });
export const readFile = (repo: string, source: DiffSource, path: string) =>
  invoke<FileText>("read_file", { repo, source, path });
export const saveFile = (repo: string, path: string, fingerprint: string, text: string) =>
  invoke<void>("save_file", { repo, path, fingerprint, text });
export const blameFile = (repo: string, hash: string | null, path: string) =>
  invoke<BlameLine[]>("blame_file", { repo, hash, path });
export const fileHistory = (repo: string, hash: string | null, path: string) =>
  invoke<FileVersion[]>("file_history", { repo, hash, path });
export const listFiles = (repo: string, hash: string) =>
  invoke<string[]>("list_files", { repo, hash });
export const branchLink = (repo: string, name: string) =>
  invoke<string>("branch_link", { repo, name });
export const commitLink = (repo: string, remote: string, hash: string) =>
  invoke<string>("commit_link", { repo, remote, hash });
export const openTerminal = (repo: string) => invoke<void>("open_terminal", { repo });
export const copyText = (text: string) => invoke<void>("copy_text", { text });
