"use client";

import type { Photo, Product } from "@/lib/types";
import { PhotoTile } from "./PhotoTile";
import { btnSecondary, btnText } from "./ui";

/** 「照片」畫面裡的一件商品：看這件有哪些照片、搬移照片、拆散 */
export function ProductCard({
  product,
  photos,
  selectedPhotos,
  movableCount,
  photoErrors,
  onMoveSelectedHere,
  onDissolve,
  onRemovePhoto,
  onTogglePhoto,
  onZoom,
  onEdit,
}: {
  product: Product;
  photos: Photo[];
  selectedPhotos: Set<string>;
  /** 已勾選、且不在這個商品裡的照片數 */
  movableCount: number;
  photoErrors: Record<string, string>;
  onMoveSelectedHere: () => void;
  onDissolve: () => void;
  onRemovePhoto: (photoId: string) => void;
  onTogglePhoto: (photoId: string) => void;
  onZoom: (photoId: string) => void;
  /** 打開上架資料 */
  onEdit: () => void;
}) {
  const title = product.listing?.title.trim() || product.listing?.name.trim() || product.info?.name || "";
  return (
    <article className="px-4 sm:px-5 pt-3 pb-4 border-b border-line last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3">
        <h3 className="min-w-0 text-base font-semibold">
          <button type="button" onClick={onEdit} className={`min-h-11 text-left hover:underline ${title ? "" : "text-muted"}`}>
            {title || "尚未填寫"}
          </button>
        </h3>
        <span className="text-[13px] text-muted">
          {photos.length} 張，{product.source === "ai" ? "AI 分類" : "手動"}
        </span>
        <span className="flex-1" />
        {movableCount > 0 && (
          <button type="button" onClick={onMoveSelectedHere} className={`${btnSecondary} !border-accent !text-accent !text-sm`}>
            移入已選 {movableCount} 張
          </button>
        )}
        <button type="button" onClick={onDissolve} className={btnText} title="照片放回未分類">
          拆散
        </button>
      </div>
      <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2.5">
        {photos.map((photo, i) => (
          <PhotoTile
            key={photo.id}
            photo={photo}
            selected={selectedPhotos.has(photo.id)}
            busy={false}
            error={photoErrors[photo.id]}
            onToggle={() => onTogglePhoto(photo.id)}
            onRemove={() => onRemovePhoto(photo.id)}
            removeLabel="移出此商品"
            onZoom={() => onZoom(photo.id)}
            badge={{ n: i + 1, role: photo.role, defect: photo.role === "瑕疵" }}
          />
        ))}
      </div>
    </article>
  );
}
