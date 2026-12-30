import { useEffect, useState } from "react";
import * as api from "./api";
import type { CommitDetails } from "./api";
import type { OpenedFile } from "./RepoView";
import { FileList } from "./FileList";

type Props = {
  repoPath: string;
  hash: string;
  openedFile: OpenedFile | null;
  canRebase: boolean;
  onOpenFile: (opened: OpenedFile) => void;
  onSelect: (hash: string) => void;
  onNewBranch: () => void;
  onRebase: () => void;
};

export function CommitDetailsPanel({
  repoPath,
  hash,
  openedFile,
  canRebase,
  onOpenFile,
  onSelect,
  onNewBranch,
  onRebase,
}: Props) {
  const [details, setDetails] = useState<CommitDetails | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setError(null);
    api.commitDetails(repoPath, hash).then(
      (loaded) => current && setDetails(loaded),
      (reason) => current && setError(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [repoPath, hash]);

  if (error) return <aside className="panel empty">{error}</aside>;
  if (details?.hash !== hash) return <aside className="panel empty">Loading commit…</aside>;

  const [subject, ...body] = details.message.split("\n");
  return (
    <aside className="panel">
      <div className="commit-info">
        <h2>{subject}</h2>
        {body.length > 0 && <pre>{body.join("\n").trim()}</pre>}
        <p>
          {details.author} <span className="muted">{details.email}</span>
        </p>
        <p className="muted">{new Date(details.timestamp * 1000).toLocaleString()}</p>
        <p>
          <code className="hash">{hash}</code>
        </p>
        {details.parents.length > 0 && (
          <p>
            Parents:{" "}
            {details.parents.map((parent) => (
              <button key={parent} className="link" onClick={() => onSelect(parent)}>
                {parent.slice(0, 7)}
              </button>
            ))}
          </p>
        )}
        <div className="commit-actions">
          <button onClick={onNewBranch}>New branch from here</button>
          <button
            disabled={!canRebase}
            title="Reorder, squash, edit or drop this commit and the ones after it"
            onClick={onRebase}
          >
            Rewrite from here
          </button>
        </div>
      </div>
      <h3>Changed files ({details.files.length})</h3>
      <FileList
        files={details.files}
        openedPath={openedFile?.file.path}
        onOpen={(file) => onOpenFile({ source: { kind: "commit", hash }, file })}
      />
    </aside>
  );
}
