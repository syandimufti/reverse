import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Repo, Worktree } from "./api";
import { watchForDrag, type Dragged } from "./DragLayer";
import { Icon, type IconName } from "./Icon";
import type { Label } from "./labels";

type SectionProps = {
  icon: IconName;
  title: string;
  count: number;
  open: boolean;
  children: ReactNode;
};

function Section({ icon, title, count, open, children }: SectionProps) {
  return (
    <details open={open}>
      <summary>
        <Icon name={icon} /> {title} <span>{count}</span>
      </summary>
      <ul>{children}</ul>
    </details>
  );
}

type Props = {
  repo: Repo;
  selected: string | null;
  open: boolean;
  active: boolean;
  onOpen: (open: boolean) => void;
  onSelect: (hash: string) => void;
  onCheckOut: (label: Label) => void;
  onDrag: (dragged: Dragged) => void;
  onDrop: (target: Label) => void;
  onMenu: (hash: string, labels: Label[]) => void;
  onOpenWorktree: (path: string) => void;
  onWorktreeMenu: (worktree: Worktree) => void;
};

export function Sidebar({
  repo,
  selected,
  open,
  active,
  onOpen,
  onSelect,
  onCheckOut,
  onDrag,
  onDrop,
  onMenu,
  onOpenWorktree,
  onWorktreeMenu,
}: Props) {
  const [filter, setFilter] = useState("");
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!active) return;
    const focusFilter = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.altKey || event.code !== "KeyF") return;
      event.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", focusFilter);
    return () => window.removeEventListener("keydown", focusFilter);
  }, [active]);

  const matches = (name: string) => name.toLowerCase().includes(filter.toLowerCase());
  const local = repo.branches.filter(({ name }) => matches(name));
  const remote = repo.remoteBranches.filter(({ name }) => matches(name));
  const worktrees = repo.worktrees.filter(({ path }) => matches(path));
  const stashes = repo.stashes.filter(({ name }) => matches(name));
  const tags = repo.tags.filter(({ name }) => matches(name));

  if (!open) {
    const counts: [IconName, string, number][] = [
      ["laptop", "Local branches", local.length],
      ["cloud", "Remote branches", remote.length],
      ["tree", "Worktrees", worktrees.length],
      ["stash", "Stashes", stashes.length],
      ["tag", "Tags", tags.length],
    ];
    return (
      <nav className="sidebar rail">
        <button className="plain" aria-label="Show sidebar" title="Show sidebar" onClick={() => onOpen(true)}>
          <Icon name="right" />
        </button>
        {counts.map(([icon, title, count]) => (
          <button key={icon} className="plain" title={title} onClick={() => onOpen(true)}>
            <Icon name={icon} />
            <small>{count}</small>
          </button>
        ))}
      </nav>
    );
  }

  const branchRow = (label: Label, extra?: ReactNode) => (
    <li
      key={label.local ?? label.remote}
      className={label.current ? "drop-zone current" : "drop-zone"}
      onPointerDown={(event) =>
        watchForDrag(event, (x, y) => onDrag({ kind: "branch", label, x, y }))
      }
      onPointerUp={() => onDrop(label)}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(label.hash, [label]);
      }}
    >
      <button
        className="ref"
        title={label.local ?? label.remote!}
        aria-pressed={selected === label.hash}
        onClick={() => onSelect(label.hash)}
        onDoubleClick={() => !label.current && onCheckOut(label)}
      >
        {label.local ?? label.remote}
      </button>
      {extra}
    </li>
  );

  return (
    <nav className="sidebar">
      <header>
        <button className="plain" aria-label="Hide sidebar" title="Hide sidebar" onClick={() => onOpen(false)}>
          <Icon name="left" />
        </button>
        Viewing{" "}
        <b>{local.length + remote.length + worktrees.length + stashes.length + tags.length}</b>
      </header>
      <input
        ref={search}
        type="search"
        placeholder="Filter (⌘ + Option + F)"
        aria-label="Filter branches, worktrees, stashes and tags"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <Section icon="laptop" title="Local" count={local.length} open>
        {local.map(({ name, hash, track }) =>
          branchRow(
            { kind: "branch", name, hash, local: name, remote: null, current: name === repo.branch },
            track && <em>{track}</em>,
          ),
        )}
      </Section>
      <Section icon="cloud" title="Remote" count={remote.length} open>
        {remote.map(({ name, hash }) =>
          branchRow({ kind: "branch", name, hash, local: null, remote: name, current: false }),
        )}
      </Section>
      <Section icon="tree" title="Worktrees" count={worktrees.length} open>
        {worktrees.map((worktree) => (
          <li
            key={worktree.path}
            className={worktree.path === repo.path ? "current" : undefined}
            onContextMenu={(event) => {
              event.preventDefault();
              onWorktreeMenu(worktree);
            }}
          >
            <button
              className="ref"
              title={worktree.path}
              disabled={worktree.isMissing}
              onClick={() => onOpenWorktree(worktree.path)}
            >
              {worktree.path.split("/").at(-1)}
            </button>
            <em>{worktree.isMissing ? "missing" : (worktree.branch ?? "detached")}</em>
          </li>
        ))}
      </Section>
      <Section icon="stash" title="Stashes" count={stashes.length} open>
        {stashes.map(({ name, hash }) => (
          <li
            key={hash}
            onContextMenu={(event) => {
              event.preventDefault();
              onMenu(hash, []);
            }}
          >
            <button className="ref" title={name} aria-pressed={selected === hash} onClick={() => onSelect(hash)}>
              {name}
            </button>
          </li>
        ))}
      </Section>
      <Section icon="tag" title="Tags" count={tags.length} open={false}>
        {tags.map(({ name, hash }) => (
          <li
            key={name}
            onContextMenu={(event) => {
              event.preventDefault();
              onMenu(hash, [{ kind: "tag", name, hash, local: null, remote: null, current: false }]);
            }}
          >
            <button className="ref" title={name} aria-pressed={selected === hash} onClick={() => onSelect(hash)}>
              {name}
            </button>
          </li>
        ))}
      </Section>
    </nav>
  );
}
