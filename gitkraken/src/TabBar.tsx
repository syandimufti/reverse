function labelOf(path: string, paths: string[]) {
  const segments = path.split(/[\\/]/);
  const name = segments.at(-1);
  const isShared = paths.some((other) => other !== path && other.split(/[\\/]/).at(-1) === name);
  return isShared ? segments.slice(-2).join("/") : name;
}

type Props = {
  paths: string[];
  active: string | null;
  onSelect: (path: string | null) => void;
  onClose: (path: string) => void;
};

export function TabBar({ paths, active, onSelect, onClose }: Props) {
  return (
    <div className="tabs" role="tablist" aria-label="Open repositories">
      {paths.map((path) => (
        <div key={path} className={path === active ? "tab active" : "tab"} role="presentation">
          <button
            role="tab"
            aria-selected={path === active}
            title={path}
            onClick={() => onSelect(path)}
          >
            {labelOf(path, paths)}
          </button>
          <button
            className="close"
            aria-label={`Close ${labelOf(path, paths)}`}
            onClick={() => onClose(path)}
          >
            ×
          </button>
        </div>
      ))}
      <button
        className="new-tab"
        aria-label="Open another repository"
        title="Open another repository"
        onClick={() => onSelect(null)}
      >
        +
      </button>
    </div>
  );
}
