import { useEffect, useState } from "react";
import * as api from "./api";
import type { CommitDetails } from "./api";
import { Avatar } from "./Avatar";
import { CommitFiles } from "./CommitFiles";
import type { OpenedFile } from "./RepoView";

type PersonProps = { name: string; email: string; action: string; timestamp: number };

function Person({ name, email, action, timestamp }: PersonProps) {
  return (
    <div className="person" title={email}>
      <Avatar name={name} email={email} size={36} />
      <p>
        {name}
        <small>
          {action} {new Date(timestamp * 1000).toLocaleString()}
        </small>
      </p>
    </div>
  );
}

type Props = {
  repoPath: string;
  hash: string;
  openedFile: OpenedFile | null;
  onOpenFile: (opened: OpenedFile) => void;
  onSelect: (hash: string) => void;
};

export function CommitDetailsPanel({ repoPath, hash, openedFile, onOpenFile, onSelect }: Props) {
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
      <p className="panel-title" title={hash}>
        Commit: <code>{hash.slice(0, 7)}</code>
      </p>
      <div className="commit-message">
        <h2>{subject}</h2>
        {body.length > 0 && <pre>{body.join("\n").trim()}</pre>}
      </div>
      <div className="commit-info">
        <Person
          name={details.author}
          email={details.email}
          action="authored"
          timestamp={details.timestamp}
        />
        {(details.committer !== details.author || details.committerEmail !== details.email) && (
          <Person
            name={details.committer}
            email={details.committerEmail}
            action="committed"
            timestamp={details.commitTimestamp}
          />
        )}
        {details.parents.length > 0 && (
          <p>
            {details.parents.length === 1 ? "Parent: " : "Parents: "}
            {details.parents.map((parent) => (
              <button key={parent} className="link" onClick={() => onSelect(parent)}>
                {parent.slice(0, 7)}
              </button>
            ))}
          </p>
        )}
      </div>
      <CommitFiles
        repoPath={repoPath}
        hash={hash}
        changed={details.files}
        openedPath={openedFile?.file.path}
        onOpen={(file) => onOpenFile({ source: { kind: "commit", hash }, file })}
      />
    </aside>
  );
}
