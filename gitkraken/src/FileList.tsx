import type { FileChange } from "./api";

const MAX_FILES = 500;
const STATUS_NAMES: Record<string, string> = {
  A: "Added",
  C: "Copied",
  D: "Deleted",
  M: "Modified",
  R: "Renamed",
  T: "Type changed",
  U: "Conflicted",
  "?": "Untracked",
};

type Props = {
  files: FileChange[];
  openedPath: string | undefined;
  onOpen: (file: FileChange) => void;
  action?: { label: string; disabled: boolean; onClick: (file: FileChange) => void };
};

export function FileList({ files, openedPath, onOpen, action }: Props) {
  return (
    <ul className="files">
      {files.slice(0, MAX_FILES).map((file) => (
        <li key={file.path}>
          <button
            className="file"
            aria-pressed={file.path === openedPath}
            title={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}
            onClick={() => onOpen(file)}
          >
            <span className={`status status-${file.status}`} title={STATUS_NAMES[file.status]}>
              {file.status}
            </span>
            <bdi>{file.path}</bdi>
          </button>
          {action && (
            <button disabled={action.disabled} onClick={() => action.onClick(file)}>
              {action.label}
            </button>
          )}
        </li>
      ))}
      {files.length > MAX_FILES && <li className="muted">and {files.length - MAX_FILES} more files</li>}
    </ul>
  );
}
