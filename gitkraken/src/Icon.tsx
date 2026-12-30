const PATHS = {
  laptop: "M3 3.5h10v7H3zM1.5 13h13",
  cloud: "M4.5 12.5a3 3 0 0 1 0-6 4 4 0 0 1 7.6 1 2.5 2.5 0 0 1-.6 5z",
  tag: "M2.5 2.5h5l6 6-5 5-6-6zM5 5h.01",
  tree: "M8 14V8M8 2 4 7h2l-3 4h10l-3-4h2z",
  stash: "M2.5 9.5v4h11v-4M8 2v7M5 6l3 3 3-3",
  pop: "M2.5 9.5v4h11v-4M8 9V2M5 5l3-3 3 3",
  undo: "M3 3v4h4M3.5 7a5 5 0 1 1 .5 4",
  redo: "M13 3v4H9M12.5 7a5 5 0 1 0-.5 4",
  pull: "M8 2v8M4.5 7 8 10.5 11.5 7M3 13.5h10",
  push: "M8 11V2.5M4.5 6 8 2.5 11.5 6M3 13.5h10",
  branch:
    "M4.5 5v6M11.5 5c0 3-3 3.5-7 4.5M3.0 3.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M3.0 12.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M10.0 3.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0",
  pullRequest:
    "M4 5v6M12 11V6.5a2 2 0 0 0-2-2H7.5M9.5 2.5l-2 2 2 2M2.5 3.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M2.5 12.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M10.5 12.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0",
  terminal: "M2.5 4 6.5 8l-4 4M8 12.5h5.5",
  gear: "M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.200 11.200l1.4 1.4M3.4 12.600l1.4-1.4M11.200 4.800l1.4-1.4",
  down: "M4 6.5 8 10.5l4-4",
  up: "M4 9.5 8 5.5l4 4",
  left: "M9.5 4 5.5 8l4 4",
  right: "M6.5 4l4 4-4 4",
  warning: "M8 2 1.5 13.5h13zM8 6.5v3.5M8 12h.01",
  check: "M3 8.5 6.5 12 13 4.5",
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 14 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
