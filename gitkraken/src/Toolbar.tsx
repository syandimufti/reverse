import * as api from "./api";
import type { Repo } from "./api";
import type { RunAction } from "./RepoView";

type Props = {
  repo: Repo;
  busy: string | null;
  run: RunAction;
  undoLabel: string | undefined;
  onUndo: () => void;
  onPush: () => void;
  onOpen: () => void;
  onNewBranch: () => void;
  onStash: () => void;
};

export function Toolbar({
  repo,
  busy,
  run,
  undoLabel,
  onUndo,
  onPush,
  onOpen,
  onNewBranch,
  onStash,
}: Props) {
  const disabled = busy !== null;
  const noRemote = repo.remotes.length === 0;
  const { staged, unstaged, conflicted } = repo.status;
  const canStash =
    repo.head !== null &&
    repo.operation === null &&
    conflicted.length === 0 &&
    staged.length + unstaged.length > 0;
  const position =
    repo.operation?.kind === "rebase"
      ? `Rebasing ${repo.operation.branch}`
      : (repo.branch ?? `Detached at ${repo.head?.slice(0, 7)}`);
  const current = repo.branches.find((branch) => branch.name === repo.branch);
  const track = current?.track;
  const isPushed = current?.upstream != null && track !== "gone";
  let pullRequestHint = "Create a pull request for this branch in your browser";
  if (!isPushed) pullRequestHint = "Push this branch first";
  else if (track?.includes("ahead")) pullRequestHint = `Not everything is pushed yet: ${track}`;
  return (
    <header className="toolbar">
      <button className="repo-name" title={repo.path} disabled={disabled} onClick={onOpen}>
        <small>Repository</small>
        {repo.path.split(/[\\/]/).pop()}
      </button>
      <div className="current-branch">
        <small>Branch</small>
        <span>
          {position}
          {track && <em>{track}</em>}
        </span>
      </div>
      <div className="actions">
        <button
          disabled={disabled || noRemote}
          onClick={() => run("Fetching", () => api.fetchAll(repo.path))}
        >
          Fetch
        </button>
        <button
          disabled={disabled || noRemote}
          onClick={() => run("Pulling", () => api.pull(repo.path), "move")}
        >
          Pull
        </button>
        <button disabled={disabled || noRemote || !repo.branch || !repo.head} onClick={onPush}>
          Push
        </button>
        <button
          disabled={disabled || !isPushed}
          title={pullRequestHint}
          onClick={() => run("Opening browser", () => api.openPullRequest(repo.path))}
        >
          Pull request
        </button>
        <button disabled={disabled} onClick={onNewBranch}>
          New branch
        </button>
        <button disabled={disabled || !canStash} onClick={onStash}>
          Stash
        </button>
        <button
          disabled={disabled || !undoLabel || repo.operation !== null}
          title={undoLabel ? `Undo: ${undoLabel}` : "Nothing to undo"}
          onClick={onUndo}
        >
          Undo
        </button>
      </div>
      <span className="busy" role="status">
        {busy && `${busy}…`}
      </span>
    </header>
  );
}
