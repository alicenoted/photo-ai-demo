"use client";

import { useEffect, useRef, useState } from "react";
import type { SyncStatus } from "../useSync";
import { ConfirmDialog } from "./ConfirmDialog";
import { CloudIcon } from "./icons";
import { btnPrimary, btnSecondary, btnText, inputCls } from "./ui";

/** 跨裝置同步：右上角顯示狀態，點開可輸入密語、立即同步、關閉 */
export function SyncPanel({
  enabled,
  status,
  onEnable,
  onDisable,
  onSyncNow,
}: {
  enabled: boolean;
  status: SyncStatus;
  onEnable: (pass: string) => Promise<string | null>;
  onDisable: () => void;
  onSyncNow: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmingOff, setConfirmingOff] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // 點外面或按 Esc 關閉
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const time = status.lastSyncAt
    ? new Date(status.lastSyncAt).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false })
    : null;
  const failed = enabled ? status.phase === "error" : !!status.message;
  const summary = failed
    ? "同步有問題"
    : !enabled
    ? "開啟同步"
    : status.phase === "syncing"
    ? "同步中…"
    : time
    ? `已同步 ${time}`
    : "同步已開啟";

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`${btnText} ${failed ? "!text-flaw" : ""}`}
      >
        <CloudIcon /> {summary}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-40 w-[min(340px,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-4 shadow-lg text-[15px] space-y-3">
          <p className="font-semibold">跨裝置同步</p>
          {status.message && (
            <p className={`text-sm ${failed ? "text-flaw" : "text-muted"}`}>{status.message}</p>
          )}
          {enabled ? (
            <>
              {status.phase === "idle" && !!status.waiting && (
                <p className="text-sm text-flaw">{status.waiting} 張照片等其他裝置上傳完再下載</p>
              )}
              <p className="text-sm text-muted">照片、分組和上架資料會自動同步到輸入同一組密語的裝置。</p>
              <div className="flex gap-2">
                <button type="button" onClick={onSyncNow} disabled={status.phase === "syncing"} className={`${btnSecondary} flex-1`}>
                  立即同步
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setConfirmingOff(true);
                  }}
                  className={btnText}
                >
                  關閉同步
                </button>
              </div>
            </>
          ) : (
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setErr(null);
                const error = await onEnable(pass);
                setBusy(false);
                if (error) setErr(error);
                else {
                  setOpen(false);
                  setPass("");
                }
              }}
            >
              <p className="text-sm text-muted">
                手機和電腦輸入同一組密語（Vercel 環境變數 SYNC_PASSPHRASE）就會看到同一份。這台原有的資料會合併，不會被蓋掉。
              </p>
              <input
                type="password"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                placeholder="同步密語"
                aria-label="同步密語"
                autoComplete="current-password"
                className={inputCls}
              />
              <button type="submit" disabled={busy || !pass.trim()} className={`${btnPrimary} w-full`}>
                {busy ? "確認中…" : "開啟同步"}
              </button>
              {err && <p className="text-sm text-flaw">{err}</p>}
            </form>
          )}
        </div>
      )}

      {confirmingOff && (
        <ConfirmDialog
          title="關閉這台裝置的同步？"
          confirmLabel="關閉同步"
          cancelLabel="繼續同步"
          onConfirm={() => {
            setConfirmingOff(false);
            onDisable();
          }}
          onCancel={() => setConfirmingOff(false)}
        >
          <p>這台裝置和雲端的資料都會保留，之後再開啟會重新合併。</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
