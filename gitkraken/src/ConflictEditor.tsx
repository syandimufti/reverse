import { memo, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import type { ConflictedFile, Repo, Side } from "./api";
import { Code } from "./Code";
import {
  buildBlocks,
  isDecided,
  isWholeSide,
  resolutionOf,
  setSide,
  sidesOf,
  takenLines,
  toggleLine,
  UNDECIDED,
  type Block,
  type Choice,
  type ConflictBlock,
  type Lines,
} from "./conflictText";
import { Icon } from "./Icon";
import type { RunAction } from "./RepoView";

const LETTERS: Record<Side, string> = { current: "A", incoming: "B" };
const SIDES: Side[] = ["current", "incoming"];
const JUMP_MARGIN = 60;

// Keeps unsaved choices when the editor is closed and opened again.
const drafts = new Map<string, Choice[]>();

const isConflict = (block: Block): block is ConflictBlock => block.kind === "conflict";

const PlainLines = memo(function PlainLines({ lines, start }: { lines: Lines; start: number }) {
  return (
    <tbody>
      {lines.text.map((text, line) => (
        <tr key={line}>
          <td className="pick" />
          <td className="number">{start + line}</td>
          <td className="take" />
          <td className="code">
            <Code text={text} html={lines.html?.[line]} />
          </td>
        </tr>
      ))}
    </tbody>
  );
});

type TakeProps = { taken: boolean; disabled: boolean; onClick: () => void };

function TakeButton({ taken, disabled, onClick }: TakeProps) {
  const label = taken ? "Don't take this line" : "Take this line";
  return (
    <button
      className={taken ? "take-line taken" : "take-line"}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    />
  );
}

type SideLinesProps = {
  block: ConflictBlock;
  side: Side;
  start: number;
  choice: Choice;
  onChange: (index: number, choice: Choice) => void;
};

function SideLines({ block, side, start, choice, onChange }: SideLinesProps) {
  const lines = block[side];
  // Both sides get the same height, so that they stay aligned while scrolling.
  const height = Math.max(block.current.text.length, block.incoming.text.length, 1);
  const isEdited = choice.edited !== null;
  return (
    <tbody className={`side-${side}`} data-conflict={block.index}>
      {Array.from({ length: height }, (_, line) => {
        const exists = line < lines.text.length;
        return (
          <tr key={line} className={exists ? undefined : "filler"}>
            <td className="pick">
              {line === 0 && (
                <input
                  type="checkbox"
                  aria-label={`Take all of ${LETTERS[side]} in conflict ${block.index + 1}`}
                  title={`Take all of ${LETTERS[side]} in this conflict`}
                  disabled={isEdited}
                  checked={isWholeSide(choice, side, lines)}
                  onChange={(event) =>
                    onChange(block.index, setSide(choice, side, lines, event.target.checked))
                  }
                />
              )}
            </td>
            <td className="number">{exists && start + line}</td>
            <td className="take">
              {exists && (
                <TakeButton
                  taken={choice[side].includes(line)}
                  disabled={isEdited}
                  onClick={() => onChange(block.index, toggleLine(choice, side, line))}
                />
              )}
            </td>
            <td className="code">
              {exists ? (
                <Code text={lines.text[line]} html={lines.html?.[line]} />
              ) : (
                line === 0 && <em>These lines do not exist here</em>
              )}
            </td>
          </tr>
        );
      })}
    </tbody>
  );
}

type OutputProps = {
  block: ConflictBlock;
  start: number;
  choice: Choice;
  onChange: (index: number, choice: Choice) => void;
};

function OutputLines({ block, start, choice, onChange }: OutputProps) {
  const [editing, setEditing] = useState(false);
  const { index } = block;
  const resolution = resolutionOf(block, choice);
  let status = `Conflict ${index + 1}`;
  if (choice.edited !== null) status += choice.edited === "" ? ": lines removed" : ": edited by hand";
  else if (!isDecided(choice)) status += ": choose lines from A or B above";
  return (
    <tbody data-conflict={index} className={isDecided(choice) ? "decided" : "undecided"}>
      <tr className="output-tools">
        <td colSpan={4}>
          <span>{status}</span>
          <button onClick={() => setEditing(!editing)}>{editing ? "Done" : "Edit"}</button>
          {choice.edited === null ? (
            !isDecided(choice) && (
              <button
                title="Leave both sides out of the file"
                onClick={() => onChange(index, { ...choice, edited: "" })}
              >
                Take neither
              </button>
            )
          ) : (
            <button
              onClick={() => {
                setEditing(false);
                onChange(index, { ...choice, edited: null });
              }}
            >
              Undo edit
            </button>
          )}
        </td>
      </tr>
      {editing ? (
        <tr>
          <td colSpan={4}>
            <textarea
              autoFocus
              aria-label={`Result of conflict ${index + 1}`}
              spellCheck={false}
              rows={Math.min(Math.max(resolution.split("\n").length, 3), 16)}
              value={resolution}
              onChange={(event) => onChange(index, { ...choice, edited: event.target.value })}
            />
          </td>
        </tr>
      ) : choice.edited !== null ? (
        resolution
          .replace(/\n$/, "")
          .split("\n")
          .map(
            (text, line) =>
              resolution !== "" && (
                <tr key={line} className="edited">
                  <td className="pick" />
                  <td className="number">{start + line}</td>
                  <td className="take" />
                  <td className="code">{text}</td>
                </tr>
              ),
          )
      ) : (
        takenLines(choice).map(({ side, line }, position) => (
          <tr key={`${side}-${line}`} className={`side-${side}`}>
            <td className="pick" />
            <td className="number">{start + position}</td>
            <td className="take">
              <TakeButton
                taken
                disabled={false}
                onClick={() => onChange(index, toggleLine(choice, side, line))}
              />
            </td>
            <td className="code">
              <Code text={block[side].text[line]} html={block[side].html?.[line]} />
            </td>
          </tr>
        ))
      )}
    </tbody>
  );
}

type Props = {
  repo: Repo;
  path: string;
  busy: boolean;
  run: RunAction;
  onResolved: () => void;
  onClose: () => void;
};

export function ConflictEditor({ repo, path, busy, run, onResolved, onClose }: Props) {
  const [file, setFile] = useState<ConflictedFile | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [position, setPosition] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const panes = useRef<Record<Side | "output", HTMLDivElement | null>>({
    current: null,
    incoming: null,
    output: null,
  });
  const repoPath = repo.path;

  useEffect(() => {
    let current = true;
    api.loadConflict(repoPath, path).then(
      (loaded) => {
        if (!current) return;
        setFile(loaded);
        if (!loaded.text) return;
        const draft = drafts.get(`${repoPath}\n${path}\n${loaded.text.fingerprint}`);
        const conflicts = loaded.text.sections.filter((section) => section.kind === "conflict");
        setChoices(draft ?? conflicts.map(() => UNDECIDED));
      },
      (reason) => current && setError(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [repoPath, path]);

  const text = file?.text;
  const blocks = useMemo(() => (text ? buildBlocks(text, path) : []), [text, path]);
  const conflicts = blocks.filter(isConflict);
  const sides = sidesOf(repo);
  const undecided = choices.filter((choice) => !isDecided(choice)).length;

  const jump = (index: number) => {
    setPosition(index);
    for (const pane of Object.values(panes.current)) {
      const target = pane?.querySelector<HTMLElement>(`[data-conflict="${index}"]`);
      if (pane && target) pane.scrollTop = target.offsetTop - JUMP_MARGIN;
    }
  };

  // Opens the file at its first conflict.
  useEffect(() => {
    if (blocks.length > 0) jump(0);
  }, [blocks]);

  const update = (next: Choice[]) => {
    drafts.set(`${repoPath}\n${path}\n${text?.fingerprint}`, next);
    setChoices(next);
  };
  const change = (index: number, choice: Choice) =>
    update(choices.map((existing, other) => (other === index ? choice : existing)));

  const save = async () => {
    if (!text) return;
    const resolutions = conflicts.map((block) => resolutionOf(block, choices[block.index]));
    const saved = await run("Saving", () =>
      api.saveConflict(repoPath, path, text.fingerprint, resolutions),
    );
    if (!saved) return;
    drafts.delete(`${repoPath}\n${path}\n${text.fingerprint}`);
    onResolved();
  };
  const takeSide = async (side: Side) => {
    if (await run("Resolving", () => api.takeSide(repoPath, path, side))) onResolved();
  };

  const syncScroll = (from: Side, to: Side) => {
    const [source, target] = [panes.current[from], panes.current[to]];
    if (!source || !target) return;
    target.scrollTop = source.scrollTop;
  };

  const sideTitle = (side: Side) => {
    const { name, hash } = sides[side];
    const isBranch = side === "current" || repo.operation?.kind === "merge";
    return (
      <>
        <b className="letter">{LETTERS[side]}</b>
        <span>
          {hash && `Commit ${hash.slice(0, 7)}${isBranch ? " on" : ":"} `}
          <strong>{name}</strong>
        </span>
      </>
    );
  };

  const renderSide = (side: Side) => {
    let next = 1;
    return blocks.map((block, key) => {
      const start = next;
      const lines = block.kind === "text" ? block.lines : block[side];
      next += lines.text.length;
      return block.kind === "text" ? (
        <PlainLines key={key} lines={lines} start={start} />
      ) : (
        <SideLines
          key={key}
          block={block}
          side={side}
          start={start}
          choice={choices[block.index]}
          onChange={change}
        />
      );
    });
  };

  const renderOutput = () => {
    let next = 1;
    return blocks.map((block, key) => {
      const start = next;
      if (block.kind === "text") {
        next += block.lines.text.length;
        return <PlainLines key={key} lines={block.lines} start={start} />;
      }
      const choice = choices[block.index];
      next += resolutionOf(block, choice).replace(/([^\n])$/, "$1\n").split("\n").length - 1;
      return (
        <OutputLines key={key} block={block} start={start} choice={choice} onChange={change} />
      );
    });
  };

  return (
    <div className="conflict-editor">
      <header className="center-header">
        <Icon name="warning" />
        <strong>
          {path}
          {conflicts.length > 0 && (
            <small>
              {conflicts.length} {conflicts.length === 1 ? "conflict" : "conflicts"}
              {undecided > 0 && undecided < conflicts.length && `, ${undecided} left`}
            </small>
          )}
        </strong>
        {text && (
          <button
            className="primary"
            disabled={busy || undecided > 0}
            title={undecided > 0 ? "Choose what to keep for every conflict first" : undefined}
            onClick={save}
          >
            {conflicts.length === 0 ? "Mark resolved" : "Save"}
          </button>
        )}
        <button className="plain" aria-label="Close editor" title="Close editor" onClick={onClose}>
          ×
        </button>
      </header>
      {error && <p className="empty">{error}</p>}
      {file && !text && (
        <div className="whole-file">
          <p>
            {file.inCurrent && file.inIncoming
              ? "This file can't be merged line by line. Choose which version to keep, or fix it in your own editor and mark it resolved."
              : "One side deleted this file and the other changed it. Choose whether to keep it."}
          </p>
          {SIDES.map((side) => (
            <button
              key={side}
              className={`side-${side}`}
              disabled={busy}
              onClick={() => takeSide(side)}
            >
              {sideTitle(side)}
              {(side === "current" ? file.inCurrent : file.inIncoming)
                ? "Keep this version"
                : "Delete the file"}
            </button>
          ))}
        </div>
      )}
      {text && conflicts.length === 0 && (
        <p className="empty">
          No conflict markers are left in this file, so it is ready to be marked resolved.
        </p>
      )}
      {conflicts.length > 0 && (
        <>
          <div className="sides">
            {SIDES.map((side) => {
              const used = conflicts.filter((block) => choices[block.index].order.includes(side));
              const isWhole = conflicts.every((block) =>
                isWholeSide(choices[block.index], side, block[side]),
              );
              return (
                <section key={side} className={`side-${side}`} aria-label={`Version ${LETTERS[side]}`}>
                  <label title={`Take ${LETTERS[side]} for every conflict in this file`}>
                    <input
                      type="checkbox"
                      checked={isWhole}
                      ref={(input) => {
                        if (input) input.indeterminate = !isWhole && used.length > 0;
                      }}
                      onChange={(event) =>
                        update(
                          conflicts.map((block) => {
                            const choice = choices[block.index];
                            return choice.edited === null
                              ? setSide(choice, side, block[side], event.target.checked)
                              : choice;
                          }),
                        )
                      }
                    />
                    {sideTitle(side)}
                  </label>
                  <div
                    className="diff-body"
                    ref={(pane) => {
                      panes.current[side] = pane;
                    }}
                    onScroll={() => syncScroll(side, side === "current" ? "incoming" : "current")}
                  >
                    <table>{renderSide(side)}</table>
                  </div>
                </section>
              );
            })}
          </div>
          <div className="output">
            <header>
              <strong>Output</strong>
              <span>
                conflict {position + 1} of {conflicts.length}
                <button
                  aria-label="Previous conflict"
                  title="Previous conflict"
                  disabled={position === 0}
                  onClick={() => jump(position - 1)}
                >
                  <Icon name="up" />
                </button>
                <button
                  aria-label="Next conflict"
                  title="Next conflict"
                  disabled={position === conflicts.length - 1}
                  onClick={() => jump(position + 1)}
                >
                  <Icon name="down" />
                </button>
              </span>
              <button
                disabled={undecided === conflicts.length}
                onClick={() => update(conflicts.map(() => UNDECIDED))}
              >
                Reset
              </button>
            </header>
            <div
              className="diff-body"
              ref={(pane) => {
                panes.current.output = pane;
              }}
            >
              <table>{renderOutput()}</table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
