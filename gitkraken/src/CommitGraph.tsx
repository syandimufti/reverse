import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, type KeyboardEvent } from "react";
import type { Commit, Edge, Repo } from "./api";
import { branchDragProps, type BranchDrop } from "./dragBranch";

const ROW_HEIGHT = 30;
const LANE_WIDTH = 16;
const MAX_VISIBLE_LANES = 16;
const COLORS = ["#5ad1b5", "#f2b04a", "#e8718d", "#6fa8f5", "#b58cf0", "#a5cc5b", "#f0895a", "#5cc3e6"];

type Label = { name: string; kind: "head" | "branch" | "remote" | "tag" };

const laneX = (lane: number) => LANE_WIDTH * (lane + 1);
const colorOf = (index: number) => COLORS[index % COLORS.length];
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function edgePath({ from, to }: Edge, y: number) {
  const [x1, x2, bottom, middle] = [laneX(from), laneX(to), y + ROW_HEIGHT, y + ROW_HEIGHT / 2];
  return from === to
    ? `M${x1} ${y}V${bottom}`
    : `M${x1} ${y}C${x1} ${middle} ${x2} ${middle} ${x2} ${bottom}`;
}

function labelsByCommit(repo: Repo) {
  const labels = new Map<string, Label[]>();
  const all: (Label & { hash: string })[] = [
    ...repo.branches.map(({ name, hash }) => ({
      name,
      hash,
      kind: name === repo.branch ? ("head" as const) : ("branch" as const),
    })),
    ...repo.remoteBranches.map(({ name, hash }) => ({ name, hash, kind: "remote" as const })),
    ...repo.tags.map(({ name, hash }) => ({ name, hash, kind: "tag" as const })),
  ];
  if (!repo.branch && repo.head) all.unshift({ name: "HEAD", hash: repo.head, kind: "head" });
  for (const { hash, ...label } of all) {
    const existing = labels.get(hash);
    if (existing) existing.push(label);
    else labels.set(hash, [label]);
  }
  for (const list of labels.values()) list.sort((a, b) => Number(b.kind === "head") - Number(a.kind === "head"));
  return labels;
}

function laneCount(commits: Commit[]) {
  let highest = 0;
  for (const { graph } of commits) {
    highest = Math.max(highest, graph.lane, ...graph.edges.map((edge) => edge.to));
  }
  return Math.min(highest + 1, MAX_VISIBLE_LANES);
}

type Props = {
  repo: Repo;
  selected: string | null;
  busy: boolean;
  onSelect: (hash: string | null) => void;
  onLoadMore: () => void;
  onDropBranch: (drop: BranchDrop) => void;
};

export function CommitGraph({ repo, selected, busy, onSelect, onLoadMore, onDropBranch }: Props) {
  const { commits, status } = repo;
  const scroller = useRef<HTMLDivElement>(null);
  const labels = useMemo(() => labelsByCommit(repo), [repo]);
  const graphWidth = useMemo(() => LANE_WIDTH * (laneCount(commits) + 1), [commits]);
  const virtualizer = useVirtualizer({
    count: commits.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  const selectedIndex = useMemo(
    () => commits.findIndex((commit) => commit.hash === selected),
    [commits, selected],
  );
  useEffect(() => {
    if (selectedIndex >= 0) virtualizer.scrollToIndex(selectedIndex);
  }, [selectedIndex, virtualizer]);

  const moveSelection = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const target = selectedIndex + step;
    if (target < 0) onSelect(null);
    else if (target < commits.length) onSelect(commits[target].hash);
  };

  const rows = virtualizer.getVirtualItems();
  const firstEdgeRow = Math.max((rows[0]?.index ?? 0) - 1, 0);
  const visible = commits.slice(firstEdgeRow, (rows.at(-1)?.index ?? -1) + 1);
  const changeCount = status.staged.length + status.unstaged.length + status.conflicted.length;
  const columns = { gridTemplateColumns: `170px ${graphWidth}px minmax(160px, 1fr) 130px 150px` };

  return (
    <div className="graph">
      <button
        className="working-row"
        aria-pressed={selected === null}
        onClick={() => onSelect(null)}
      >
        Working changes
        <span>{changeCount === 0 ? "Clean" : `${changeCount} changed`}</span>
      </button>
      <div className="graph-header" style={columns}>
        <span>Branch / tag</span>
        <span>Graph</span>
        <span>Message</span>
        <span>Author</span>
        <span>Date</span>
      </div>
      <div
        className="graph-scroll"
        ref={scroller}
        tabIndex={0}
        role="listbox"
        aria-label="Commits"
        onKeyDown={moveSelection}
      >
        {commits.length === 0 && <p className="empty">No commits yet. Stage files and make the first one.</p>}
        <div className="graph-rows" style={{ height: virtualizer.getTotalSize() }}>
          {rows.map((row) => {
            const commit = commits[row.index];
            const commitLabels = labels.get(commit.hash) ?? [];
            return (
              <div
                key={commit.hash}
                className="commit-row"
                role="option"
                aria-selected={commit.hash === selected}
                style={{ ...columns, height: ROW_HEIGHT, transform: `translateY(${row.start}px)` }}
                onClick={() => onSelect(commit.hash)}
              >
                <span className="labels" title={commitLabels.map((label) => label.name).join("\n")}>
                  {commitLabels.slice(0, 1).map((label) => (
                    <span
                      key={label.name}
                      className={`label ${label.kind}`}
                      {...(label.kind !== "tag" &&
                        label.name !== "HEAD" &&
                        branchDragProps(label.name, onDropBranch))}
                    >
                      {label.name}
                    </span>
                  ))}
                  {commitLabels.length > 1 && <small>+{commitLabels.length - 1}</small>}
                </span>
                <span />
                <span className="subject" title={commit.subject}>
                  {commit.subject}
                </span>
                <span className="muted">{commit.author}</span>
                <span className="muted">{dateFormat.format(commit.timestamp * 1000)}</span>
              </div>
            );
          })}
          <svg
            className="graph-lines"
            width={graphWidth}
            height={visible.length * ROW_HEIGHT}
            style={{ transform: `translateY(${firstEdgeRow * ROW_HEIGHT}px)` }}
            aria-hidden="true"
          >
            {visible.map(({ hash, graph }, index) =>
              graph.edges.map((edge, edgeIndex) => (
                <path
                  key={`${hash}-${edgeIndex}`}
                  d={edgePath(edge, (index + 0.5) * ROW_HEIGHT)}
                  stroke={colorOf(edge.color)}
                />
              )),
            )}
            {visible.map(({ hash, parents, graph }, index) => (
              <circle
                key={hash}
                className={parents.length > 1 ? "merge" : undefined}
                cx={laneX(graph.lane)}
                cy={(index + 0.5) * ROW_HEIGHT}
                r={parents.length > 1 ? 4 : 5.5}
                stroke={colorOf(graph.color)}
                fill={colorOf(graph.color)}
              />
            ))}
          </svg>
        </div>
        {repo.hasMore && (
          <button className="load-more" disabled={busy} onClick={onLoadMore}>
            Load older commits
          </button>
        )}
      </div>
    </div>
  );
}
