import type { PointerEvent } from "react";

type Props = {
  label: string;
  width: number;
  min: number;
  max: () => number;
  /** The edge of the column that the handle sits on. */
  edge: "left" | "right";
  onResize: (width: number) => void;
  onDone: (width: number) => void;
  onReset: () => void;
};

export function ResizeHandle({ label, width, min, max, edge, onResize, onDone, onReset }: Props) {
  const start = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const handle = event.currentTarget;
    const startX = event.clientX;
    const limit = Math.max(max(), min);
    let next: number | null = null;
    handle.setPointerCapture(event.pointerId);
    handle.onpointermove = ({ clientX }) => {
      const moved = edge === "right" ? clientX - startX : startX - clientX;
      next = Math.round(Math.min(Math.max(width + moved, min), limit));
      onResize(next);
    };
    handle.onlostpointercapture = () => {
      handle.onpointermove = null;
      handle.onlostpointercapture = null;
      if (next !== null) onDone(next);
    };
  };

  return (
    <i
      className={`resize-handle ${edge}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label}`}
      title="Drag to resize, double-click to reset"
      onPointerDown={start}
      onDoubleClick={onReset}
    />
  );
}
