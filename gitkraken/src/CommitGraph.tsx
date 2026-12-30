import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import type { Commit, Edge, Repo } from "./api";
import { Avatar } from "./Avatar";
import { conflictSummary } from "./conflictText";
import { showMenu } from "./contextMenu";
import { watchForDrag, type Dragged } from "./DragLayer";
import { Icon } from "./Icon";
import type { Label } from "./labels";
import { LabelTag } from "./LabelTag";
import { ResizeHandle } from "./ResizeHandle";

const ROW_HEIGHT = 28;
const LANE_WIDTH = 22;
const CURVE = 9;
const AVATAR_SIZE = 18;
const MIN_GRAPH_WIDTH = 110;
const MIN_COLUMN_WIDTH = 44;
const MIN_MESSAGE_WIDTH = 120;
const MAX_VISIBLE_LANES = 16;
const COLORS = ["#23b5c4", "#2f7bff", "#a33be0", "#e0359a", "#e5354b", "#f07a2a", "#e3c12f", "#3fbf62"];

export const COLUMNS = { author: "Author", date: "Date", hash: "SHA" };
export type Column = keyof typeof COLUMNS;

type Resizable = "labels" | "graph" | Column;
/** The columns that the user resized. */
export type Widths = Partial<Record<Resizable, number>>;

const DEFAULT_WIDTHS = { labels: 190, author: 130, date: 150, hash: 76 };
const AGES: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365],
  ["month", 30],
  ["week", 7],
  ["day", 1],
];

const laneX = (lane: number) => LANE_WIDTH * (lane + 0.75);
const colorOf = (index: number) => COLORS[index % COLORS.length];
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const ageFormat = new Intl.RelativeTimeFormat("en");

function edgePath({ from, via, to }: Edge, y: number) {
  const [start, middle, end, bottom] = [laneX(from), laneX(via), laneX(to), y + ROW_HEIGHT];
  const out = Math.sign(middle - start) * CURVE;
  const back = Math.sign(end - middle) * CURVE;
  let path = `M${start} ${y}`;
  if (out) path += `H${middle - out}Q${middle} ${y} ${middle} ${y + CURVE}`;
  if (!back) return `${path}V${bottom}`;
  return `${path}V${bottom - CURVE}Q${middle} ${bottom} ${middle + back} ${bottom}H${end}`;
}

function laneCount(commits: Commit[]) {
  let highest = 0;
  for (const { graph } of commits) {
    highest = Math.max(highest, graph.lane, ...graph.edges.map((edge) => edge.via));
  }
  return highest + 1;
}

function ageOf(timestamp: number) {
  const days = Math.floor((Date.now() / 1000 - timestamp) / 86400);
  const age = AGES.find(([, length]) => days >= length);
  return age ? ageFormat.format(-Math.floor(days / age[1]), age[0]) : null;
}

/** Marks the first commit of every older period: yesterday, a week ago, a month ago. */
function ageMarkers(commits: Commit[]) {
  const markers = new Map<string, string>();
  let oldest = Infinity;
  let last: string | null = null;
  for (const { hash, timestamp } of commits) {
    if (timestamp >= oldest) continue;
    oldest = timestamp;
    const age = ageOf(timestamp);
    if (age && age !== last) markers.set(hash, age);
    last = age;
  }
  return markers;
}

/** For each commit, the colors of the lines that lead from a stash down to its base. */
function stashColors(commits: Commit[]) {
  const colors = new Map<string, Set<number>>();
  let open: { base: string; color: number }[] = [];
  for (const { hash, parents, isStash, graph } of commits) {
    open = open.filter((line) => line.base !== hash);
    if (isStash) open.push({ base: parents[0], color: graph.color });
    if (open.length > 0) colors.set(hash, new Set(open.map((line) => line.color)));
  }
  return colors;
}

/** Everything that can be reached from `hash`. Children always come before their parents. */
function historyOf(commits: Commit[], hash: string) {
  const history = new Set([hash]);
  for (const commit of commits) {
    if (history.has(commit.hash)) commit.parents.forEach((parent) => history.add(parent));
  }
  return history;
}

type Props = {
  repo: Repo;
  labels: Label[];
  selected: string | null;
  busy: boolean;
  columns: Column[];
  widths: Widths;
  onColumns: (columns: Column[]) => void;
  onWidths: (widths: Widths) => void;
  onSelect: (hash: string | null) => void;
  onLoadMore: () => void;
  onDrag: (dragged: Dragged) => void;
  onDrop: (target: Label) => void;
  onMenu: (hash: string, labels: Label[]) => void;
  onCheckOut: (label: Label) => void;
};

export function CommitGraph({
  repo,
  labels,
  selected,
  busy,
  columns,
  widths,
  onColumns,
  onWidths,
  onSelect,
  onLoadMore,
  onDrag,
  onDrop,
  onMenu,
  onCheckOut,
}: Props) {
  const { commits, status } = repo;
  const scroller = useRef<HTMLDivElement>(null);
  const labelsByCommit = useMemo(() => Map.groupBy(labels, (label) => label.hash), [labels]);
  const markers = useMemo(() => ageMarkers(commits), [commits]);
  const dashed = useMemo(() => stashColors(commits), [commits]);
  const lanes = useMemo(() => laneCount(commits), [commits]);
  const message = useRef<HTMLSpanElement>(null);
  // Saved when the drag ends, so that the other tabs do not render on every move.
  const [resized, setResized] = useState<Widths | null>(null);
  const chosen = resized ?? widths;
  const fullGraphWidth = Math.max(LANE_WIDTH * (lanes + 0.5), MIN_GRAPH_WIDTH);
  const graphWidth = Math.min(
    chosen.graph ?? LANE_WIDTH * (MAX_VISIBLE_LANES + 0.5),
    fullGraphWidth,
  );
  const sizes = { ...DEFAULT_WIDTHS, ...chosen, graph: graphWidth };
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

  const [hovered, setHovered] = useState<string | null>(null);
  const hoveredIndex = useMemo(
    () => commits.findIndex((commit) => commit.hash === hovered),
    [commits, hovered],
  );

  const history = useMemo(() => hovered && historyOf(commits, hovered), [commits, hovered]);

  const openMenu = (event: MouseEvent, hash: string) => {
    event.preventDefault();
    onSelect(hash);
    onMenu(hash, labelsByCommit.get(hash) ?? []);
  };

  const chooseLabel = (others: Label[]) =>
    showMenu(
      others.map((label) => ({
        text: label.kind === "tag" ? `Tag ${label.name}` : `Checkout ${label.local ?? label.remote}`,
        enabled: label.kind === "branch" && !busy,
        action: () => onCheckOut(label),
      })),
    );

  const allColumns = Object.keys(COLUMNS) as Column[];
  const chooseColumns = () =>
    showMenu(
      allColumns.map((column) => ({
        text: COLUMNS[column],
        checked: columns.includes(column),
        action: () =>
          onColumns(
            allColumns.filter((other) => columns.includes(other) !== (other === column)),
          ),
      })),
    );

  const rows = virtualizer.getVirtualItems();
  const firstEdgeRow = Math.max((rows[0]?.index ?? 0) - 1, 0);
  const visible = commits.slice(firstEdgeRow, (rows.at(-1)?.index ?? -1) + 1);
  const changeCount = status.staged.length + status.unstaged.length + status.conflicted.length;
  const extraWidths = columns.map((column) => `${sizes[column]}px`).join(" ");
  const grid = {
    gridTemplateColumns: `${sizes.labels}px ${graphWidth}px minmax(${MIN_MESSAGE_WIDTH}px, 1fr) ${extraWidths}`,
  };

  const widest = (column: Resizable) => {
    const limit = sizes[column] + message.current!.offsetWidth - MIN_MESSAGE_WIDTH;
    return column === "graph" ? Math.min(limit, fullGraphWidth) : limit;
  };
  const saveWidths = (next: Widths) => {
    onWidths(next);
    setResized(null);
  };
  const resizeHandle = (column: Resizable, label: string, edge: "left" | "right") => (
    <ResizeHandle
      label={label}
      width={sizes[column]}
      min={MIN_COLUMN_WIDTH}
      max={() => widest(column)}
      edge={edge}
      onResize={(width) => setResized({ ...widths, [column]: width })}
      onDone={(width) => saveWidths({ ...widths, [column]: width })}
      onReset={() => {
        const { [column]: _, ...others } = widths;
        saveWidths(others);
      }}
    />
  );

  return (
    <div className="graph">
      <div className="graph-header" style={grid}>
        <span>Branch / tag{resizeHandle("labels", "Branch / tag", "right")}</span>
        <span>Graph{resizeHandle("graph", "Graph", "right")}</span>
        <span ref={message}>Commit message</span>
        {columns.map((column) => (
          <span key={column}>
            {resizeHandle(column, COLUMNS[column], "left")}
            {COLUMNS[column]}
          </span>
        ))}
        <button className="plain" aria-label="Choose columns" title="Choose columns" onClick={chooseColumns}>
          <Icon name="gear" />
        </button>
      </div>
      <button
        className={status.conflicted.length > 0 ? "working-row warning" : "working-row"}
        aria-pressed={selected === null}
        onClick={() => onSelect(null)}
      >
        {status.conflicted.length > 0 ? (
          <>
            <Icon name="warning" /> {conflictSummary(repo)}
          </>
        ) : (
          <>
            Working changes
            <span>{changeCount === 0 ? "Clean" : `${changeCount} changed`}</span>
          </>
        )}
      </button>
      <div
        className="graph-scroll"
        ref={scroller}
        tabIndex={0}
        role="listbox"
        aria-label="Commits"
        onKeyDown={moveSelection}
      >
        {commits.length === 0 && <p className="empty">No commits yet. Stage files and make the first one.</p>}
        <div
          className="graph-rows"
          style={{ height: virtualizer.getTotalSize() }}
          onPointerOver={({ target }) => {
            const labelled = (target as Element).closest<HTMLElement>("[data-labels]");
            setHovered(labelled?.dataset.labels ?? null);
          }}
          onPointerLeave={() => setHovered(null)}
        >
          {rows.map((row) => {
            const commit = commits[row.index];
            const commitLabels = labelsByCommit.get(commit.hash) ?? [];
            const [label] = commitLabels;
            const color = colorOf(commit.graph.color);
            const marker = markers.get(commit.hash);
            const cells: Record<Column, string> = {
              author: commit.author,
              date: dateFormat.format(commit.timestamp * 1000),
              hash: commit.hash.slice(0, 7),
            };
            return (
              <div
                key={commit.hash}
                className={history && !history.has(commit.hash) ? "commit-row faded" : "commit-row"}
                role="option"
                aria-selected={commit.hash === selected}
                style={
                  {
                    ...grid,
                    "--lane": color,
                    height: ROW_HEIGHT,
                    transform: `translateY(${row.start}px)`,
                  } as CSSProperties
                }
                onPointerDown={(event) =>
                  !commit.isStash &&
                  watchForDrag(event, (x, y) =>
                    onDrag({ kind: "commit", hash: commit.hash, subject: commit.subject, x, y }),
                  )
                }
                onClick={() => onSelect(commit.hash)}
                onContextMenu={(event) => openMenu(event, commit.hash)}
              >
                <span className="labels" data-labels={label && commit.hash}>
                  {label && (
                    <>
                      <LabelTag
                        label={label}
                        onDrag={onDrag}
                        onDrop={onDrop}
                        onCheckOut={onCheckOut}
                      />
                      {commitLabels.length > 1 && (
                        <button
                          className="more-labels"
                          aria-label="Show the other branches and tags"
                          onClick={() => chooseLabel(commitLabels.slice(1))}
                        >
                          +{commitLabels.length - 1}
                        </button>
                      )}
                      <i />
                    </>
                  )}
                </span>
                <span className="lane-cell">
                  {label && <i className="connector" style={{ width: laneX(commit.graph.lane) }} />}
                  <i className="band" style={{ left: laneX(commit.graph.lane) }} />
                </span>
                <span className="subject" title={commit.subject}>
                  {commit.subject}
                  {commit.preview && <small>{commit.preview}</small>}
                </span>
                {columns.map((column) => (
                  <span key={column} className="muted">
                    {cells[column]}
                  </span>
                ))}
                {marker && <em className="age">{marker}</em>}
              </div>
            );
          })}
          <svg
            className="graph-lines"
            width={graphWidth}
            height={visible.length * ROW_HEIGHT}
            style={{ left: sizes.labels, transform: `translateY(${firstEdgeRow * ROW_HEIGHT}px)` }}
            aria-hidden="true"
          >
            {visible.map(({ hash, graph }, index) =>
              graph.edges.map((edge, edgeIndex) => (
                <path
                  key={`${hash}-${edgeIndex}`}
                  className={dashed.get(hash)?.has(edge.color) ? "dashed" : undefined}
                  d={edgePath(edge, (index + 0.5) * ROW_HEIGHT)}
                  stroke={colorOf(edge.color)}
                />
              )),
            )}
            {visible.map(({ hash, parents, author, email, isStash, graph }, index) => {
              const [x, y, color] = [
                laneX(graph.lane),
                (index + 0.5) * ROW_HEIGHT,
                colorOf(graph.color),
              ];
              if (isStash) {
                return (
                  <rect key={hash} className="dashed" x={x - 8} y={y - 8} width="16" height="16" stroke={color} />
                );
              }
              if (parents.length > 1) return <circle key={hash} cx={x} cy={y} r="5" fill={color} />;
              return (
                <g key={hash}>
                  <Avatar
                    name={author}
                    email={email}
                    size={AVATAR_SIZE}
                    x={x - AVATAR_SIZE / 2}
                    y={y - AVATAR_SIZE / 2}
                  />
                  <circle cx={x} cy={y} r={AVATAR_SIZE / 2} fill="none" stroke={color} />
                </g>
              );
            })}
          </svg>
          {hovered && hoveredIndex >= 0 && (
            <div
              className="label-list"
              data-labels={hovered}
              style={
                {
                  "--lane": colorOf(commits[hoveredIndex].graph.color),
                  top: hoveredIndex * ROW_HEIGHT,
                } as CSSProperties
              }
              onClick={() => onSelect(hovered)}
              onContextMenu={(event) => openMenu(event, hovered)}
            >
              {labelsByCommit.get(hovered)?.map((label) => (
                <LabelTag
                  key={`${label.kind} ${label.local ?? label.remote ?? label.name}`}
                  label={label}
                  onDrag={onDrag}
                  onDrop={onDrop}
                  onCheckOut={onCheckOut}
                />
              ))}
            </div>
          )}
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
