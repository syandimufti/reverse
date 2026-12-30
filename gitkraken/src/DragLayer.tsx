import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { Icon } from "./Icon";
import type { Label } from "./labels";

const START_DISTANCE = 5;

export type Dragged = { x: number; y: number } & (
  | { kind: "branch"; label: Label }
  | { kind: "commit"; hash: string; subject: string }
);

/** Calls `onStart` once the pointer has moved far enough to be a drag and not a click. */
export function watchForDrag(event: ReactPointerEvent, onStart: (x: number, y: number) => void) {
  if (event.button !== 0) return;
  event.stopPropagation();
  const { clientX, clientY } = event;
  const watching = new AbortController();
  const { signal } = watching;
  window.addEventListener(
    "pointermove",
    (move) => {
      if (Math.hypot(move.clientX - clientX, move.clientY - clientY) < START_DISTANCE) return;
      watching.abort();
      onStart(move.clientX, move.clientY);
    },
    { signal },
  );
  window.addEventListener("pointerup", () => watching.abort(), { signal });
}

type Props = { dragged: Dragged; onEnd: () => void };

/** Shows the dragged item under the pointer. Drop zones handle the release themselves. */
export function DragLayer({ dragged, onEnd }: Props) {
  const layer = useRef<HTMLDivElement>(null);

  // A layout effect, so that even a very quick release is noticed.
  useLayoutEffect(() => {
    let zone: Element | null = null;
    const stopping = new AbortController();
    const { signal } = stopping;
    window.addEventListener(
      "pointermove",
      (event) => {
        layer.current!.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
        zone?.classList.remove("over");
        zone = document.elementFromPoint(event.clientX, event.clientY)?.closest(".drop-zone") ?? null;
        zone?.classList.add("over");
      },
      { signal },
    );
    window.addEventListener("pointerup", onEnd, { signal });
    window.addEventListener("pointercancel", onEnd, { signal });
    window.addEventListener("blur", onEnd, { signal });
    window.addEventListener("keydown", (event) => event.key === "Escape" && onEnd(), { signal });
    document.body.classList.add("dragging");
    return () => {
      stopping.abort();
      zone?.classList.remove("over");
      document.body.classList.remove("dragging");
    };
  }, [onEnd]);

  return (
    <div
      ref={layer}
      className="drag-layer"
      style={{ transform: `translate(${dragged.x}px, ${dragged.y}px)` }}
    >
      {dragged.kind === "branch" ? (
        <>
          {dragged.label.current && <Icon name="check" size={12} />}
          <b>{dragged.label.name}</b>
          {dragged.label.local && <Icon name="laptop" size={12} />}
          {dragged.label.remote && <Icon name="cloud" size={12} />}
        </>
      ) : (
        <>
          <code>{dragged.hash.slice(0, 7)}</code>
          <b>{dragged.subject}</b>
        </>
      )}
    </div>
  );
}
