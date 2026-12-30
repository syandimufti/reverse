import * as api from "./api";
import type { Repo } from "./api";
import type { RunAction } from "./App";

type Props = {
  repo: Repo;
  busy: string | null;
  run: RunAction;
  onOpen: () => void;
  onNewBranch: () => void;
};

export function Toolbar({ repo, busy, run, onOpen, onNewBranch }: Props) {
  const disabled = busy !== null;
  const noRemote = repo.remotes.length === 0;
  const track = repo.branches.find((branch) => branch.name === repo.branch)?.track;
  return (
    <header className="toolbar">
      <button className="repo-name" title={repo.path} disabled={disabled} onClick={onOpen}>
        <small>Repository</small>
        {repo.path.split(/[\\/]/).pop()}
      </button>
      <div className="current-branch">
        <small>Branch</small>
        <span>
          {repo.branch ?? `Detached at ${repo.head?.slice(0, 7)}`}
          {track && <em>{track}</em>}
        </span>
      </div>
      <div className="actions">
        <button disabled={disabled || noRemote} onClick={() => run("Fetching", () => api.fetchAll(repo.path))}>
          Fetch
        </button>
        <button disabled={disabled || noRemote} onClick={() => run("Pulling", () => api.pull(repo.path))}>
          Pull
        </button>
        <button
          disabled={disabled || noRemote || !repo.branch || !repo.head}
          onClick={() => run("Pushing", () => api.push(repo.path))}
        >
          Push
        </button>
        <button disabled={disabled} onClick={onNewBranch}>
          New branch
        </button>
      </div>
      <span className="busy" role="status">
        {busy && `${busy}…`}
      </span>
    </header>
  );
}
