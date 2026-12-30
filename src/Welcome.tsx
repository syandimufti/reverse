type Props = {
  recent: string[];
  busy: boolean;
  onChoose: () => void;
  onOpen: (path: string) => void;
};

export function Welcome({ recent, busy, onChoose, onOpen }: Props) {
  return (
    <div className="welcome">
      <h1>gitgraph</h1>
      <p>Open a folder that contains a Git repository.</p>
      <button className="primary" disabled={busy} onClick={onChoose}>
        Open repository
      </button>
      {recent.length > 0 && (
        <>
          <h2>Recent</h2>
          <ul>
            {recent.map((path) => (
              <li key={path}>
                <button className="recent" disabled={busy} onClick={() => onOpen(path)}>
                  <strong>{path.split(/[\\/]/).pop()}</strong>
                  <span>{path}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
