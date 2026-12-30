import { useEffect, useState } from "react";
import * as api from "./api";
import type { DiffSource, FileVersion } from "./api";
import { Avatar } from "./Avatar";

type Props = {
  repoPath: string;
  source: DiffSource;
  path: string;
  onOpen: (version: FileVersion) => void;
};

export function FileHistory({ repoPath, source, path, onOpen }: Props) {
  const [versions, setVersions] = useState<FileVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api.fileHistory(repoPath, source.kind === "commit" ? source.hash : null, path).then(
      (loaded) => current && setVersions(loaded),
      (reason) => current && setError(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [repoPath, source, path]);

  if (error) return <p className="empty">{error}</p>;
  if (!versions) return <p className="empty">Loading history…</p>;
  if (versions.length === 0) return <p className="empty">This file has no commits yet.</p>;
  return (
    <ul className="history">
      {versions.map((version) => (
        <li key={version.hash}>
          <button onClick={() => onOpen(version)}>
            <Avatar name={version.author} email={version.email} size={26} />
            <span>
              {version.subject}
              <small>
                {version.author}, {new Date(version.timestamp * 1000).toLocaleString()}
                {version.file.originalPath && `, renamed from ${version.file.originalPath}`}
              </small>
            </span>
            <code className="hash">{version.hash.slice(0, 7)}</code>
          </button>
        </li>
      ))}
    </ul>
  );
}
