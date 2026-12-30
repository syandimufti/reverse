import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import * as api from "./api";
import { RepoView } from "./RepoView";
import { TabBar } from "./TabBar";
import { Welcome } from "./Welcome";

const RECENT_KEY = "recentRepos";
const TABS_KEY = "openTabs";

type Tabs = { paths: string[]; active: string | null };

function readRecent(): string[] {
  return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
}

function remember(path: string) {
  const recent = [path, ...readRecent().filter((other) => other !== path)].slice(0, 8);
  localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
}

function readTabs(): Tabs {
  return JSON.parse(localStorage.getItem(TABS_KEY) ?? '{"paths":[],"active":null}');
}

function closeTab({ paths, active }: Tabs, closed: string): Tabs {
  const index = paths.indexOf(closed);
  const left = paths.filter((path) => path !== closed);
  return { paths: left, active: active === closed ? (left[index] ?? left.at(-1) ?? null) : active };
}

function tabForShortcut(event: KeyboardEvent, { paths, active }: Tabs): string | null | undefined {
  if (event.ctrlKey && event.key === "Tab") {
    const step = event.shiftKey ? -1 : 1;
    const from = active === null ? (event.shiftKey ? 0 : -1) : paths.indexOf(active);
    return paths.at((from + step) % paths.length);
  }
  if (!event.metaKey && !event.ctrlKey) return undefined;
  if (event.key === "t") return null;
  return /^[1-9]$/.test(event.key) ? paths[Number(event.key) - 1] : undefined;
}

export function App() {
  const [tabs, setTabs] = useState(readTabs);
  // Restored tabs load only when they are first shown.
  const [visited, setVisited] = useState<ReadonlySet<string | null>>(() => new Set([tabs.active]));
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (next: Tabs) => {
    const stillOpen = [...visited].filter((path) => path === null || next.paths.includes(path));
    setVisited(new Set([...stillOpen, next.active]));
    setTabs(next);
    setError(null);
    localStorage.setItem(TABS_KEY, JSON.stringify(next));
  };

  const openPath = async (path: string) => {
    setOpening(true);
    try {
      const root = await api.findRoot(path);
      remember(root);
      const paths = tabs.paths.includes(root) ? tabs.paths : [...tabs.paths, root];
      update({ paths, active: root });
    } catch (reason) {
      setError(String(reason));
    }
    setOpening(false);
  };

  const chooseFolder = async () => {
    const path = await open({ directory: true, title: "Open a Git repository" });
    if (path) await openPath(path);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const active = tabForShortcut(event, tabs);
      if (active === undefined) return;
      event.preventDefault();
      update({ ...tabs, active });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <>
      {tabs.paths.length > 0 && (
        <TabBar
          paths={tabs.paths}
          active={tabs.active}
          onSelect={(active) => update({ ...tabs, active })}
          onClose={(path) => update(closeTab(tabs, path))}
        />
      )}
      {error && (
        <div className="error" role="alert">
          <pre>{error}</pre>
          <button onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}
      <div className="views">
        {tabs.paths
          .filter((path) => visited.has(path))
          .map((path) => (
            <RepoView
              key={path}
              path={path}
              active={path === tabs.active}
              onOpenAnother={chooseFolder}
              onClose={() => update(closeTab(tabs, path))}
            />
          ))}
        {tabs.active === null && (
          <Welcome recent={readRecent()} busy={opening} onChoose={chooseFolder} onOpen={openPath} />
        )}
      </div>
    </>
  );
}
