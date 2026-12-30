import { watchForDrag, type Dragged } from "./DragLayer";
import { Icon } from "./Icon";
import type { Label } from "./labels";

type Props = {
  label: Label;
  onDrag: (dragged: Dragged) => void;
  onDrop: (target: Label) => void;
  onCheckOut: (label: Label) => void;
};

export function LabelTag({ label, onDrag, onDrop, onCheckOut }: Props) {
  return (
    <span
      className={`label${label.current ? " current" : ""}${label.kind === "head" ? "" : " drop-zone"}`}
      onDoubleClick={() => label.kind === "branch" && !label.current && onCheckOut(label)}
      onPointerDown={(event) =>
        label.kind === "branch" &&
        watchForDrag(event, (x, y) => onDrag({ kind: "branch", label, x, y }))
      }
      onPointerUp={() => label.kind !== "head" && onDrop(label)}
    >
      {label.current && <Icon name="check" size={12} />}
      <b>{label.name}</b>
      {label.local && <Icon name="laptop" size={12} />}
      {label.remote && <Icon name="cloud" size={12} />}
      {label.kind === "tag" && <Icon name="tag" size={12} />}
    </span>
  );
}
