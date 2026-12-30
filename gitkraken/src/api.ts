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
  mergeMessage: string | null;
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
  | { kind: "staged" | "unstaged" | "untracked" | "conflicted" };

export type DiffLine = {
  kind: "context" | "added" | "removed" | "note";
  old: number | null;
  new: number | null;
  text: string;
};

export type Diff = {
  binary: boolean;
  truncated: boolean;
  hunks: { header: string; lines: DiffLine[] }[];
};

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
