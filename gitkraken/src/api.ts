import { invoke } from "@tauri-apps/api/core";

export type Edge = { from: number; to: number; color: number };

export type Commit = {
  hash: string;
  parents: string[];
  author: string;
  timestamp: number;
  subject: string;
  graph: { lane: number; color: number; edges: Edge[] };
};

export type Branch = { name: string; hash: string; upstream: string | null; track: string };
export type Ref = { name: string; hash: string };
export type FileChange = { path: string; originalPath: string | null; status: string };

export type Operation = { kind: "merge"; message: string } | { kind: "rebase"; branch: string };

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
  stashes: Ref[];
  status: { staged: FileChange[]; unstaged: FileChange[]; conflicted: FileChange[] };
  operation: Operation | null;
};

export type CommitDetails = {
  hash: string;
  parents: string[];
  author: string;
  email: string;
  timestamp: number;
  message: string;
  files: FileChange[];
};

export type DiffSource =
  | { kind: "commit"; hash: string }
  | { kind: "staged" | "unstaged" | "untracked" };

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

export type RebasePlan = {
  commits: { hash: string; author: string; message: string }[];
  published: boolean;
};
export type RebaseAction = "pick" | "squash" | "fixup" | "drop";
export type RebaseStep = { hash: string; action: RebaseAction; message: string };

export type Position = { branch: string | null; head: string | null };
export type UndoKind = "commit" | "move" | "switch" | "createBranch";
export type UndoStep = { kind: UndoKind; before: Position; after: Position };

export const findRoot = (path: string) => invoke<string>("find_root", { path });
export const loadRepo = (repo: string, limit: number) => invoke<Repo>("load_repo", { repo, limit });
export const commitDetails = (repo: string, hash: string) =>
  invoke<CommitDetails>("commit_details", { repo, hash });
export const fileDiff = (repo: string, source: DiffSource, file: FileChange) =>
  invoke<Diff>("file_diff", { repo, source, path: file.path, originalPath: file.originalPath });
export const stage = (repo: string, paths: string[]) => invoke<void>("stage", { repo, paths });
export const unstage = (repo: string, paths: string[]) => invoke<void>("unstage", { repo, paths });
export const commit = (repo: string, message: string) => invoke<void>("commit", { repo, message });
export const createBranch = (repo: string, name: string, start: string | null) =>
  invoke<void>("create_branch", { repo, name, start });
export const switchBranch = (repo: string, name: string) =>
  invoke<void>("switch_branch", { repo, name });
export const trackBranch = (repo: string, name: string) =>
  invoke<void>("track_branch", { repo, name });
export const merge = (repo: string, name: string) => invoke<void>("merge", { repo, name });
export const abortMerge = (repo: string) => invoke<void>("abort_merge", { repo });
export const fetchAll = (repo: string) => invoke<void>("fetch", { repo });
export const pull = (repo: string) => invoke<void>("pull", { repo });
export const push = (repo: string) => invoke<void>("push", { repo });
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
export const planRebase = (repo: string, hash: string) =>
  invoke<RebasePlan>("plan_rebase", { repo, hash });
export const startRebase = (repo: string, hash: string, steps: RebaseStep[]) =>
  invoke<void>("start_rebase", { repo, hash, steps });
export const rebaseOnto = (repo: string, name: string) =>
  invoke<void>("rebase_onto", { repo, name });
export const continueRebase = (repo: string) => invoke<void>("continue_rebase", { repo });
export const skipRebase = (repo: string) => invoke<void>("skip_rebase", { repo });
export const abortRebase = (repo: string) => invoke<void>("abort_rebase", { repo });
export const undo = (repo: string, step: UndoStep) => invoke<void>("undo", { repo, step });
export const markResolved = (repo: string, path: string) =>
  invoke<void>("mark_resolved", { repo, path });
export const saveStash = (repo: string, message: string, includeUntracked: boolean) =>
  invoke<void>("save_stash", { repo, message, includeUntracked });
export const applyStash = (repo: string, hash: string) =>
  invoke<void>("apply_stash", { repo, hash });
export const popStash = (repo: string, hash: string) => invoke<void>("pop_stash", { repo, hash });
export const deleteStash = (repo: string, hash: string) =>
  invoke<void>("delete_stash", { repo, hash });
export const openPullRequest = (repo: string) => invoke<void>("open_pull_request", { repo });
