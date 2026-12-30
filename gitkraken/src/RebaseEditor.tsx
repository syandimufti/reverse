import { useEffect, useState } from "react";
import * as api from "./api";
import type { RebaseAction, RebasePlan, RebaseRange, RebaseStep } from "./api";
import type { RunAction } from "./RepoView";

const ACTIONS: { value: RebaseAction; label: string }[] = [
  { value: "pick", label: "Keep" },
  { value: "squash", label: "Squash, join messages" },
  { value: "fixup", label: "Squash, drop message" },
  { value: "drop", label: "Drop" },
];

type Props = {
  repoPath: string;
  range: RebaseRange;
  busy: boolean;
  run: RunAction;
  onClose: () => void;
};

export function RebaseEditor({ repoPath, range, busy, run, onClose }: Props) {
  const [plan, setPlan] = useState<RebasePlan | null>(null);
  const [steps, setSteps] = useState<RebaseStep[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api.planRebase(repoPath, range).then(
      (loaded) => {
        if (!current) return;
        setPlan(loaded);
        setSteps(loaded.commits.map(({ hash, message }) => ({ hash, message, action: "pick" })));
      },
      (reason) => current && setError(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [repoPath, range]);

  const change = (target: string, changes: Partial<RebaseStep>) =>
    setSteps(steps.map((step) => (step.hash === target ? { ...step, ...changes } : step)));
  const move = (index: number, offset: number) => {
    const next = [...steps];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setSteps(next);
  };
  const start = async () => {
    onClose();
    await run("Rebasing", () => api.startRebase(repoPath, range, steps), "move");
  };

  const firstKept = steps.find((step) => step.action !== "drop");
  const unchanged = steps.every(
    (step, index) =>
      step.action === "pick" &&
      step.hash === plan?.commits[index].hash &&
      step.message === plan.commits[index].message,
  );
  let problem: string | null = null;
  if (plan && !firstKept) problem = "At least one commit has to stay.";
  else if (firstKept && firstKept.action !== "pick")
    problem = "The first kept commit has nothing before it to be squashed into.";
  else if (steps.some((step) => step.action !== "drop" && !step.message.trim()))
    problem = "Every kept commit needs a message.";

  return (
    <div className="rebase-editor">
      <header className="center-header">
        <strong>{range.kind === "onto" ? `Rebase onto ${range.name}` : "Rewrite commits"}</strong>
        <span className="muted">Oldest first</span>
        <button onClick={onClose}>Cancel</button>
        <button
          className="primary"
          disabled={busy || !plan || (range.kind === "from" && unchanged) || problem !== null}
          onClick={start}
        >
          Start rebase
        </button>
      </header>
      <div className="rebase-body">
        {error && <p className="empty">{error}</p>}
        {plan?.published && (
          <p className="notice">
            Some of these commits are already on a remote. After the rebase a normal push will be
            rejected, and gitgraph does not force push.
          </p>
        )}
        {problem && <p className="notice">{problem}</p>}
        <ol>
          {steps.map((step, index) => (
            <li key={step.hash} className={step.action}>
              <div className="step">
                <button aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
                  ↑
                </button>
                <button
                  aria-label="Move down"
                  disabled={index === steps.length - 1}
                  onClick={() => move(index, 1)}
                >
                  ↓
                </button>
                <select
                  aria-label="Action"
                  value={step.action}
                  onChange={(event) =>
                    change(step.hash, { action: event.target.value as RebaseAction })
                  }
                >
                  {ACTIONS.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <code className="hash">{step.hash.slice(0, 7)}</code>
                <span className="subject" title={step.message}>
                  {step.message.split("\n")[0]}
                </span>
                {(step.action === "pick" || step.action === "squash") && (
                  <button onClick={() => setEditing(editing === step.hash ? null : step.hash)}>
                    {editing === step.hash ? "Done" : "Edit message"}
                  </button>
                )}
              </div>
              {editing === step.hash && (
                <textarea
                  aria-label="New commit message"
                  rows={4}
                  value={step.message}
                  onChange={(event) => change(step.hash, { message: event.target.value })}
                />
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
