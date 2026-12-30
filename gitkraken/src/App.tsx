import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import * as api from "./api";
import type { Column, Widths } from "./CommitGraph";
import { RepoView, type PanelWidths } from "./RepoView";
import { TabBar } from "./TabBar";
import { useStored } from "./useStored";
import { Welcome } from "./Welcome";

const RECENT_KEY = "recentRepos";
const TABS_KEY = "openTabs";
const ZOOM_LEVELS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];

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
  const [columns, setColumns] = useStored<Column[]>("columns", []);
  const [widths, setWidths] = useStored<Widths>("columnWidths", {});
  const [panelWidths, setPanelWidths] = useStored<PanelWidths>("panelWidths", {});
  const [sidebarOpen, setSidebarOpen] = useStored("sidebarOpen", true);
  const [folder, setFolder] = useStored<string | null>("defaultFolder", null);
  const [zoom, setZoom] = useStored("zoom", 100);
  const [version, setVersion] = useState("");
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
    const path = await open({
      directory: true,
      title: "Open a Git repository",
      defaultPath: folder ?? undefined,
    });
    if (path) await openPath(path);
  };

  const chooseDefaultFolder = async () => {
    const path = await open({
      directory: true,
      title: "Choose the folder with your repositories",
      defaultPath: folder ?? undefined,
    });
    if (path) setFolder(path);
  };

  useEffect(() => {
    void getVersion().then(setVersion);
  }, []);

  useEffect(() => {
    void getCurrentWebview().setZoom(zoom / 100);
  }, [zoom]);

  const stepZoom = (step: 1 | -1) =>
    setZoom(ZOOM_LEVELS[ZOOM_LEVELS.indexOf(zoom) + step] ?? zoom);

  useEffect(() => {
    const onZoomKey = (event: KeyboardEvent) => {
      if (!event.metaKey && !event.ctrlKey) return;
      if (event.key === "=" || event.key === "+") stepZoom(1);
      else if (event.key === "-") stepZoom(-1);
      else if (event.key === "0") setZoom(100);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onZoomKey);
    return () => window.removeEventListener("keydown", onZoomKey);
  });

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
              recent={readRecent()}
              columns={columns}
              widths={widths}
              panelWidths={panelWidths}
              sidebarOpen={sidebarOpen}
              onColumns={setColumns}
              onWidths={setWidths}
              onPanelWidths={setPanelWidths}
              onSidebar={setSidebarOpen}
              onChoose={chooseFolder}
              onOpen={openPath}
              onClose={() => update(closeTab(tabs, path))}
            />
          ))}
        {tabs.active === null && (
          <Welcome
            recent={readRecent()}
            folder={folder}
            busy={opening}
            onChoose={chooseFolder}
            onChooseFolder={chooseDefaultFolder}
            onOpen={openPath}
          />
        )}
      </div>
      <footer className="status-bar">
        <button className="plain" aria-label="Zoom out" title="Zoom out" onClick={() => stepZoom(-1)}>
          −
        </button>
        <button className="plain" title="Reset zoom" onClick={() => setZoom(100)}>
          {zoom}%
        </button>
        <button className="plain" aria-label="Zoom in" title="Zoom in" onClick={() => stepZoom(1)}>
          +
        </button>
        <span className="version" title="Cosmo version">
          {version}
        </span>
      </footer>
    </>
  );
}
