"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { btnPrimary, btnSecondary } from "./ui";

/** 確認視窗：按鈕直接寫出動作（瀏覽器內建的 confirm 只能顯示「確定／取消」）。 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-body"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-line bg-surface text-ink p-5 shadow-xl backdrop:bg-black/50"
    >
      <h2 id="confirm-title" className="text-[17px] font-semibold">
        {title}
      </h2>
      <div id="confirm-body" className="mt-2 space-y-2 text-[15px] text-muted">
        {children}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        {/* 預設停在取消，避免誤按 Enter 就刪除 */}
        <button
          type="button"
          autoFocus
          onClick={onCancel}
          className={btnSecondary}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`${btnPrimary} ${danger ? "!bg-flaw" : ""}`}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
