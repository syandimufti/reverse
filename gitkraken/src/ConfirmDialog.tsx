import { useEffect, useRef } from "react";

export type Confirmation = {
  title: string;
  detail: string;
  action: string;
  onConfirm: () => void;
};

type Props = { confirmation: Confirmation; onClose: () => void };

export function ConfirmDialog({ confirmation, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog ref={dialog} onClose={onClose}>
      <div className="drop-options">
        <h2>{confirmation.title}</h2>
        <p className="muted">{confirmation.detail}</p>
        <div className="dialog-actions">
          <button onClick={onClose}>Cancel</button>
          <button
            className="danger"
            onClick={() => {
              onClose();
              confirmation.onConfirm();
            }}
          >
            {confirmation.action}
          </button>
        </div>
      </div>
    </dialog>
  );
}
