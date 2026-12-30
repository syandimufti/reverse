import type { FileChange } from "./api";
import { FileButton } from "./FileList";

type Folder = { folders: Map<string, Folder>; files: FileChange[] };

function buildTree(files: FileChange[]) {
  const root: Folder = { folders: new Map(), files: [] };
  for (const file of files) {
    let folder = root;
    for (const name of file.path.split("/").slice(0, -1)) {
      let next = folder.folders.get(name);
      if (!next) {
        next = { folders: new Map(), files: [] };
        folder.folders.set(name, next);
      }
      folder = next;
    }
    folder.files.push(file);
  }
  return root;
}

type Props = {
  files: FileChange[];
  openedPath: string | undefined;
  onOpen: (file: FileChange) => void;
  onMenu?: (file: FileChange) => void;
};

type FolderProps = Omit<Props, "files"> & { folder: Folder };

function FolderContents({ folder, openedPath, onOpen, onMenu }: FolderProps) {
  return (
    <ul className="files">
      {[...folder.folders].map(([name, child]) => (
        <li key={name} className="folder">
          <details open>
            <summary>{name}</summary>
            <FolderContents
              folder={child}
              openedPath={openedPath}
              onOpen={onOpen}
              onMenu={onMenu}
            />
          </details>
        </li>
      ))}
      {folder.files.map((file) => (
        <li key={file.path}>
          <FileButton
            file={file}
            name={file.path.split("/").at(-1)!}
            isOpened={file.path === openedPath}
            onOpen={onOpen}
            onMenu={onMenu}
          />
        </li>
      ))}
    </ul>
  );
}

export function FileTree({ files, ...props }: Props) {
  return <FolderContents folder={buildTree(files)} {...props} />;
}
