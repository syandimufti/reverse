import type { ReactNode } from "react";
import { Icon } from "./Icon";

type Props = {
  kind: "success" | "warning";
  title: string;
  children: ReactNode;
  onClose: () => void;
};

export function Toast({ kind, title, children, onClose }: Props) {
  return (
    <div className={`toast ${kind}`} role={kind === "warning" ? "alert" : "status"}>
      <Icon name={kind === "success" ? "check" : "warning"} size={20} />
      <p>
        <strong>{title}</strong>
        {children}
      </p>
      <button className="plain" aria-label="Dismiss" onClick={onClose}>
        ×
      </button>
    </div>
  );
}
