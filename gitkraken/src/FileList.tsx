import type { FileChange } from "./api";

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

type FileButtonProps = {
  file: FileChange;
  name: string;
  isOpened: boolean;
  onOpen: (file: FileChange) => void;
  onMenu?: (file: FileChange) => void;
};

export function FileButton({ file, name, isOpened, onOpen, onMenu }: FileButtonProps) {
  return (
    <button
      className="file"
      aria-pressed={isOpened}
      title={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}
      onClick={() => onOpen(file)}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu?.(file);
      }}
    >
      <span className={`status status-${file.status}`} title={STATUS_NAMES[file.status]}>
        {file.status}
      </span>
      <bdi>{name}</bdi>
    </button>
  );
}

type Props = {
  files: FileChange[];
  openedPath: string | undefined;
  onOpen: (file: FileChange) => void;
  onMenu?: (file: FileChange) => void;
  action?: { label: string; disabled: boolean; onClick: (file: FileChange) => void };
};

export function FileList({ files, openedPath, onOpen, onMenu, action }: Props) {
  return (
    <ul className="files">
      {files.map((file) => (
        <li key={file.path}>
          <FileButton
            file={file}
            name={file.path}
            isOpened={file.path === openedPath}
            onOpen={onOpen}
            onMenu={onMenu}
          />
          {action && (
            <button disabled={action.disabled} onClick={() => action.onClick(file)}>
              {action.label}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
