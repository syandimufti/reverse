import type { ReactNode } from "react";
import * as api from "./api";
import type { PullMode, Repo } from "./api";
import { showMenu } from "./contextMenu";
import { Icon, type IconName } from "./Icon";
import type { RunAction } from "./RepoView";

type ToolProps = {
  icon: IconName;
  title?: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
};

function Tool({ icon, title, disabled, onClick, children }: ToolProps) {
  return (
    <button className="tool" title={title} disabled={disabled} onClick={onClick}>
      {children}
      <Icon name={icon} size={18} />
    </button>
  );
}

type Props = {
  repo: Repo;
  busy: string | null;
  run: RunAction;
  undoLabel: string | undefined;
  redoLabel: string | undefined;
  recent: string[];
  onUndo: () => void;
  onRedo: () => void;
  onPush: () => void;
  onChoose: () => void;
  onOpen: (path: string) => void;
  onNewBranch: () => void;
  onStash: () => void;
};

export function Toolbar({
  repo,
  busy,
  run,
  undoLabel,
  redoLabel,
  recent,
  onUndo,
  onRedo,
  onPush,
  onChoose,
  onOpen,
  onNewBranch,
  onStash,
}: Props) {
  const disabled = busy !== null;
  const noRemote = repo.remotes.length === 0;
  const { staged, unstaged, conflicted } = repo.status;
  const isReady = repo.operation === null && conflicted.length === 0;
  const canStash = repo.head !== null && isReady && staged.length + unstaged.length > 0;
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

  const pull = (mode: PullMode) => run("Pulling", () => api.pull(repo.path, mode), "move");
  const chooseRepo = () =>
    showMenu([
      ...recent.map((path) => ({
        text: path.split("/").at(-1)!,
        checked: path === repo.path,
        action: () => onOpen(path),
      })),
      { item: "Separator" },
      { text: "Open a repository…", action: onChoose },
    ]);
  const chooseBranch = () =>
    showMenu(
      repo.branches.map(({ name }) => ({
        text: name,
        checked: name === repo.branch,
        action: () => {
          if (name !== repo.branch)
            void run(`Switching to ${name}`, () => api.switchBranch(repo.path, name), "switch");
        },
      })),
    );
  const choosePull = () =>
    showMenu([
      { text: "Fetch all", action: () => run("Fetching", () => api.fetchAll(repo.path)) },
      { text: "Pull (use my Git settings)", action: () => pull("configured") },
      { text: "Pull (fast-forward only)", action: () => pull("fastForwardOnly") },
      { text: "Pull (rebase)", action: () => pull("rebase") },
    ]);

  return (
    <header className="toolbar">
      <button className="place" title={repo.path} disabled={disabled} onClick={chooseRepo}>
        <small>Repository</small>
        <span>{repo.path.split("/").at(-1)}</span>
        <Icon name="down" />
      </button>
      <button
        className="place"
        title={position}
        disabled={disabled || repo.branches.length === 0}
        onClick={chooseBranch}
      >
        <small>Branch {track && <em>{track}</em>}</small>
        <span>{position}</span>
        <Icon name="down" />
      </button>
      <div className="actions">
        <Tool
          icon="undo"
          title={undoLabel ? `Undo: ${undoLabel}` : "Nothing to undo"}
          disabled={disabled || !undoLabel || repo.operation !== null}
          onClick={onUndo}
        >
          Undo
        </Tool>
        <Tool
          icon="redo"
          title={redoLabel ? `Redo: ${redoLabel}` : "Nothing to redo"}
          disabled={disabled || !redoLabel || repo.operation !== null}
          onClick={onRedo}
        >
          Redo
        </Tool>
        <div className="split-tool">
          <Tool icon="pull" disabled={disabled || noRemote} onClick={() => pull("configured")}>
            Pull
          </Tool>
          <button
            className="tool"
            aria-label="Fetch and pull options"
            title="Fetch and pull options"
            disabled={disabled || noRemote}
            onClick={choosePull}
          >
            <Icon name="down" />
          </button>
        </div>
        <Tool
          icon="push"
          disabled={disabled || noRemote || !repo.branch || !repo.head}
          onClick={onPush}
        >
          Push
        </Tool>
        <Tool icon="branch" title="New branch" disabled={disabled} onClick={onNewBranch}>
          Branch
        </Tool>
        <Tool icon="stash" disabled={disabled || !canStash} onClick={onStash}>
          Stash
        </Tool>
        <Tool
          icon="pop"
          title={repo.stashes[0] ? `Pop: ${repo.stashes[0].name}` : "No stashes"}
          disabled={disabled || !isReady || repo.stashes.length === 0}
          onClick={() =>
            run("Popping stash", () => api.popStash(repo.path, repo.stashes[0].hash))
          }
        >
          Pop
        </Tool>
        <Tool
          icon="pullRequest"
          title={pullRequestHint}
          disabled={disabled || !isPushed}
          onClick={() => run("Opening browser", () => api.openPullRequest(repo.path))}
        >
          Pull request
        </Tool>
        <Tool
          icon="terminal"
          title="Open this folder in Terminal"
          disabled={disabled}
          onClick={() => run("Opening Terminal", () => api.openTerminal(repo.path))}
        >
          Terminal
        </Tool>
      </div>
      <span className="busy" role="status">
        {busy && `${busy}…`}
      </span>
    </header>
  );
}
