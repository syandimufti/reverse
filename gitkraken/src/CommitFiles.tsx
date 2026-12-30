import { useEffect, useMemo, useState } from "react";
import * as api from "./api";
import type { FileChange } from "./api";
import { FileList } from "./FileList";
import { FileTree } from "./FileTree";
import { useStored } from "./useStored";

const MAX_FILES = 5000;
const COUNTED: Record<string, string> = {
  M: "modified",
  A: "added",
  D: "deleted",
  R: "renamed",
  C: "copied",
  T: "type changed",
};

type Props = {
  repoPath: string;
  hash: string;
  changed: FileChange[];
  openedPath: string | undefined;
  onOpen: (file: FileChange) => void;
};

export function CommitFiles({ repoPath, hash, changed, openedPath, onOpen }: Props) {
  const [view, setView] = useStored<"path" | "tree">("fileView", "path");
  const [descending, setDescending] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [paths, setPaths] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!showAll) return;
    let current = true;
    setPaths(null);
    api.listFiles(repoPath, hash).then(
      (loaded) => current && setPaths(loaded),
      (reason) => current && setError(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [repoPath, hash, showAll]);

  const files = useMemo(() => {
    const known = new Set(changed.map((file) => file.path));
    const unchanged =
      showAll && paths
        ? paths
            .filter((path) => !known.has(path))
            .map((path) => ({ path, originalPath: null, status: "" }))
        : [];
    const direction = descending ? -1 : 1;
    return [...changed, ...unchanged].sort((a, b) => direction * a.path.localeCompare(b.path));
  }, [changed, paths, showAll, descending]);

  const Files = view === "tree" ? FileTree : FileList;
  return (
    <>
      <p className="file-counts">
        {Object.entries(COUNTED).map(([status, name]) => {
          const count = changed.filter((file) => file.status === status).length;
          return (
            count > 0 && (
              <span key={status} className={`status-${status}`}>
                {count} {name}
              </span>
            )
          );
        })}
        {changed.length === 0 && "No changed files"}
      </p>
      <div className="file-options">
        <button
          title={descending ? "Sort A to Z" : "Sort Z to A"}
          onClick={() => setDescending(!descending)}
        >
          {descending ? "Z–A" : "A–Z"}
        </button>
        <div className="segments">
          <button aria-pressed={view === "path"} onClick={() => setView("path")}>
            Path
          </button>
          <button aria-pressed={view === "tree"} onClick={() => setView("tree")}>
            Tree
          </button>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={showAll}
            onChange={(event) => setShowAll(event.target.checked)}
          />
          View all files
        </label>
      </div>
      {error && <p className="empty">{error}</p>}
      <Files files={files.slice(0, MAX_FILES)} openedPath={openedPath} onOpen={onOpen} />
      {files.length > MAX_FILES && (
        <p className="muted more-files">and {files.length - MAX_FILES} more files</p>
      )}
    </>
  );
}
