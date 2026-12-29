"use client";

import type { Photo } from "@/lib/types";
import { CheckIcon, CloseIcon, ZoomIcon } from "./icons";

/** 照片編號：分組、品相說明、商品圖、下載檔名都用同一組號碼；瑕疵是橘色 */
export function PhotoNumber({ n, defect }: { n: number; defect?: boolean }) {
  return (
    <span
      className={`inline-flex flex-none items-center justify-center min-w-5 h-5 px-1 rounded-[5px] text-xs font-semibold leading-none text-on-ink tabular-nums ${
        defect ? "bg-flaw" : "bg-ink"
      }`}
    >
      {n}
    </span>
  );
}

const toolCls =
  "absolute w-8 h-8 rounded-md bg-black/60 text-white flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity";

export function PhotoTile({
  photo,
  selected,
  busy,
  error,
  onToggle,
  onRemove,
  removeLabel,
  onZoom,
  badge,
}: {
  photo: Photo;
  selected: boolean;
  /** AI 分類進行中：暫時不能勾選 */
  busy: boolean;
  error?: string;
  onToggle: () => void;
  onRemove: () => void;
  removeLabel: string;
  onZoom: () => void;
  /** 商品裡的照片：上架順序與角色（照片與品相對照） */
  badge?: { n: number; role?: string; defect?: boolean };
}) {
  return (
    <div className="min-w-0">
      <div className="relative aspect-square rounded-lg overflow-hidden bg-sunken group select-none">
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={`選取 ${photo.name}`}
          disabled={busy}
          onClick={onToggle}
          title={photo.folder ? `${photo.folder}/${photo.name}` : photo.name}
          className="absolute inset-0 w-full h-full rounded-lg focus-visible:-outline-offset-4"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.previewUrl}
            alt={photo.name}
            loading="lazy"
            draggable={false}
            className="w-full h-full object-cover"
          />
          {selected && <span className="absolute inset-0 rounded-lg border-4 border-accent" aria-hidden />}
          <span
            className={`absolute top-2 right-2 w-6 h-6 rounded-full border-2 flex items-center justify-center ${
              selected ? "bg-accent border-surface text-on-ink" : "bg-white/85 border-[#5c6366]"
            }`}
            aria-hidden
          >
            {selected && <CheckIcon size={14} />}
          </span>
        </button>

        <button type="button" onClick={onRemove} className={`${toolCls} top-1 left-1`} aria-label={removeLabel} title={removeLabel}>
          <CloseIcon size={16} />
        </button>
        <button type="button" onClick={onZoom} className={`${toolCls} bottom-1 right-1`} aria-label="放大檢視" title="放大檢視">
          <ZoomIcon size={16} />
        </button>

        {busy && (
          <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-white text-xs font-medium motion-safe:animate-pulse">
            AI 分類中
          </div>
        )}
      </div>
      {badge && (
        <div className={`mt-1.5 flex items-center gap-1.5 text-[13px] ${badge.defect ? "text-flaw" : "text-muted"}`}>
          <PhotoNumber n={badge.n} defect={badge.defect} />
          <span className="truncate">{badge.role ?? "未標記"}</span>
        </div>
      )}
      {error && <p className="mt-1 text-xs text-flaw break-words">{error}</p>}
    </div>
  );
}
