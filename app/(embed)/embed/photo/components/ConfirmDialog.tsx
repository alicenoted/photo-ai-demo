"use client";

import { useEffect, useRef, type ReactNode } from "react";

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
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 p-5 shadow-xl backdrop:bg-black/50"
    >
      <h2 id="confirm-title" className="text-base font-semibold">
        {title}
      </h2>
      <div id="confirm-body" className="mt-2 space-y-2 text-sm text-neutral-600 dark:text-neutral-400">
        {children}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        {/* 預設停在取消，避免誤按 Enter 就刪除 */}
        <button
          type="button"
          autoFocus
          onClick={onCancel}
          className="rounded-md border border-neutral-300 dark:border-neutral-700 px-4 py-2 text-sm font-medium"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`rounded-md px-4 py-2 text-sm font-medium text-white ${
            danger ? "bg-red-600 hover:bg-red-700" : "bg-sky-600 hover:bg-sky-700"
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
