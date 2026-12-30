import { useState, type ReactNode } from "react";
import * as api from "./api";
import type { Ref, Repo } from "./api";
import type { RunAction } from "./App";

type SectionProps = { title: string; count: number; children: ReactNode };

function Section({ title, count, children }: SectionProps) {
  return (
    <details open={title !== "Tags"}>
      <summary>
        {title} <span>{count}</span>
      </summary>
      <ul>{children}</ul>
    </details>
  );
}

type Props = {
  repo: Repo;
  busy: boolean;
  selected: string | null;
  run: RunAction;
  onSelect: (hash: string) => void;
};

export function Sidebar({ repo, busy, selected, run, onSelect }: Props) {
  const [filter, setFilter] = useState("");
  const matches = (ref: Ref) => ref.name.toLowerCase().includes(filter.toLowerCase());
  const branches = repo.branches.filter(matches);
  const remoteBranches = repo.remoteBranches.filter(matches);
  const tags = repo.tags.filter(matches);
  const stashes = repo.stashes.filter(matches);

  const mergeButton = (name: string) =>
    repo.branch && (
      <button
        disabled={busy}
        title={`Merge ${name} into ${repo.branch}`}
        onClick={() => run(`Merging ${name}`, () => api.merge(repo.path, name))}
      >
        Merge
      </button>
    );

  const refButton = (ref: Ref) => (
    <button
      className="ref"
      title={ref.name}
      aria-pressed={selected === ref.hash}
      onClick={() => onSelect(ref.hash)}
    >
      {ref.name}
    </button>
  );

  return (
    <nav className="sidebar">
      <input
        type="search"
        placeholder="Filter branches and tags"
        aria-label="Filter branches and tags"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <Section title="Branches" count={branches.length}>
        {branches.map((branch) => (
          <li key={branch.name} className={branch.name === repo.branch ? "current" : undefined}>
            {refButton(branch)}
            {branch.track && <em>{branch.track}</em>}
            {branch.name !== repo.branch && (
              <span className="row-actions">
                <button
                  disabled={busy}
                  onClick={() =>
                    run(`Switching to ${branch.name}`, () => api.switchBranch(repo.path, branch.name))
                  }
                >
                  Switch
                </button>
                {mergeButton(branch.name)}
              </span>
            )}
          </li>
        ))}
      </Section>
      <Section title="Remotes" count={remoteBranches.length}>
        {remoteBranches.map((branch) => (
          <li key={branch.name}>
            {refButton(branch)}
            <span className="row-actions">
              <button
                disabled={busy}
                title={`Create a local branch that tracks ${branch.name}`}
                onClick={() =>
                  run(`Checking out ${branch.name}`, () => api.trackBranch(repo.path, branch.name))
                }
              >
                Track
              </button>
              {mergeButton(branch.name)}
            </span>
          </li>
        ))}
      </Section>
      <Section title="Stashes" count={stashes.length}>
        {stashes.map((stash) => (
          <li key={stash.hash}>{refButton(stash)}</li>
        ))}
      </Section>
      <Section title="Tags" count={tags.length}>
        {tags.map((tag) => (
          <li key={tag.name}>{refButton(tag)}</li>
        ))}
      </Section>
    </nav>
  );
}
