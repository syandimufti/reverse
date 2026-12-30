import type { DragEvent } from "react";

export type BranchDrop = { source: string; target: string };

const TYPE = "application/x-gitgraph-branch";

// Browsers hide the dragged value until the drop, so the source name is kept here.
let dragged: string | null = null;

export function branchDragProps(name: string, onDrop: (drop: BranchDrop) => void) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      dragged = name;
      event.dataTransfer.setData(TYPE, name);
      event.dataTransfer.effectAllowed = "move";
    },
    onDragEnd: () => {
      dragged = null;
    },
    onDragOver: (event: DragEvent) => {
      if (dragged === null || dragged === name) return;
      event.preventDefault();
      event.currentTarget.classList.add("drop-target");
    },
    onDragLeave: (event: DragEvent) => event.currentTarget.classList.remove("drop-target"),
    onDrop: (event: DragEvent) => {
      event.currentTarget.classList.remove("drop-target");
      if (dragged === null || dragged === name) return;
      event.preventDefault();
      onDrop({ source: dragged, target: name });
      dragged = null;
    },
  };
}
