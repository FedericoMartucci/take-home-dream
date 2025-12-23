"use client";

import type { CSSProperties } from "react";
import { Modal } from "../common/Modal";

export function ConfirmDeleteModal({
  name,
  typed,
  ack,
  onTypedChange,
  onAckChange,
  onCancel,
  onConfirm
}: {
  name: string;
  typed: string;
  ack: boolean;
  onTypedChange: (value: string) => void;
  onAckChange: (value: boolean) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const trimmed = typed.trim();
  const canDelete = ack && (trimmed === name.trim() || trimmed.toUpperCase() === "DELETE");

  return (
    <Modal title="Delete floorplan" onClose={onCancel}>
      <div className="note warning">
        This action is permanent. To confirm, type <strong>{name}</strong> (or <strong>DELETE</strong>) and check the box.
      </div>
      <label className="field" style={{ marginTop: 12 } as CSSProperties}>
        <span>Confirmation</span>
        <input value={typed} onChange={(e) => onTypedChange(e.target.value)} placeholder="Type the floorplan name" autoFocus />
      </label>
      <label className="check" style={{ marginTop: 10 } as CSSProperties}>
        <input type="checkbox" checked={ack} onChange={(e) => onAckChange(e.target.checked)} />
        I understand this cannot be undone
      </label>
      <div className="btnRow" style={{ justifyContent: "flex-end", marginTop: 12 } as CSSProperties}>
        <button className="ghost" onClick={onCancel}>
          Cancel
        </button>
        <button className="danger" onClick={onConfirm} disabled={!canDelete}>
          Delete
        </button>
      </div>
    </Modal>
  );
}

