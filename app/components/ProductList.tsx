"use client";

import { useState } from "react";
import { formatPrice, latestAiPrice, missingFields, rangeText } from "@/lib/listing";
import type { Photo, Product } from "@/lib/types";
import { DownloadIcon, ListIcon } from "./icons";
import { btnPrimary, btnSecondary, btnText, checkRow } from "./ui";

/** 清單上的狀態：還缺什麼、AI 進行中、可以上架 */
export function productStatus(p: Product): { text: string; warn: boolean } {
  if (p.infoStatus === "running") return { text: "AI 填寫中…", warn: false };
  if (p.priceStatus === "running") return { text: "查行情中…", warn: false };
  if (p.infoStatus === "error") return { text: "AI 填寫失敗", warn: true };
  if (p.priceStatus === "error") return { text: "查行情失敗", warn: true };
  if (!p.listing?.title.trim() && p.infoStatus !== "done") return { text: "等 AI 填寫", warn: false };
  const missing = missingFields(p.listing);
  if (missing.length === 0) return { text: "可以上架", warn: false };
  return {
    text: missing.length <= 2 ? `還缺${missing.join("、")}` : `還缺 ${missing.length} 項`,
    warn: true,
  };
}

export const productTitle = (p: Product) =>
  p.listing?.title.trim() || p.listing?.name.trim() || p.info?.name || "";

/** 整批查價的進度 */
export interface PriceBatch {
  /** paused：停下來了，還有 rest 沒查 */
  phase: "running" | "paused" | "done";
  done: number;
  total: number;
  rest: string[];
  failed: string[];
}

/** 商品清單：電腦版固定在左邊，手機版是「商品」的第一頁 */
export function ProductList({
  products,
  photoById,
  currentId,
  onOpen,
  pendingCount,
  recognizing,
  onRecognizeAll,
  autoPrice,
  onAutoPrice,
  unpricedCount,
  priceBatch,
  onPriceAll,
  onPriceChecked,
  onPriceStop,
  onPriceResume,
  onPriceRetry,
  onPriceDismiss,
  suggestibleCount,
  onApplySuggested,
  onExportCsv,
  checked,
  onToggleChecked,
  onToggleAll,
  onCopyChecked,
}: {
  products: Product[];
  photoById: Map<string, Photo>;
  /** 右邊正在編輯的商品 */
  currentId?: string;
  onOpen: (id: string) => void;
  pendingCount: number;
  recognizing: boolean;
  onRecognizeAll: () => void;
  autoPrice: boolean;
  onAutoPrice: (on: boolean) => void;
  /** 還沒查過價的商品數 */
  unpricedCount: number;
  priceBatch: PriceBatch | null;
  onPriceAll: () => void;
  onPriceChecked: () => void;
  onPriceStop: () => void;
  onPriceResume: () => void;
  onPriceRetry: () => void;
  onPriceDismiss: () => void;
  /** 有建議價、還沒填售價的商品數 */
  suggestibleCount: number;
  onApplySuggested: () => void;
  onExportCsv: () => void;
  checked: Set<string>;
  onToggleChecked: (id: string) => void;
  onToggleAll: () => void;
  /** 複製「標題 售價」清單，回傳是否成功 */
  onCopyChecked: () => Promise<boolean>;
}) {
  const [picking, setPicking] = useState(false);
  const [copied, setCopied] = useState(false);
  const named = products.filter(productTitle);
  const count = named.filter((p) => checked.has(p.id)).length;
  const allOn = named.length > 0 && count === named.length;

  const pricing = priceBatch?.phase === "running";

  const copy = async () => {
    if (!(await onCopyChecked())) return;
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
      setPicking(false);
    }, 1200);
  };

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-bold lg:text-[17px] lg:font-semibold">商品 {products.length} 件</h1>

      <div>
        <button
          type="button"
          onClick={onRecognizeAll}
          disabled={recognizing || pricing || pendingCount === 0}
          className={`${btnPrimary} w-full lg:!bg-surface lg:!text-ink lg:border lg:border-edge`}
        >
          {recognizing ? "AI 填寫中…" : pendingCount === 0 ? "基本資料都填過了" : `AI 填商品基本資料 ${pendingCount} 件`}
        </button>
        <label
          className={checkRow}
          title="用 AI 認出的品牌型號查官方原定價、新品價、二手行情，填入空白的參考價；售價不會動。每件多 10–20 秒、會用掉搜尋額度，大量處理時建議關掉。"
        >
          <input type="checkbox" checked={autoPrice} onChange={(e) => onAutoPrice(e.target.checked)} />
          <span>
            填完順便查行情<span className="lg:hidden">，每件多 10–20 秒</span>
          </span>
        </label>

        {!priceBatch && (
          <button
            type="button"
            onClick={onPriceAll}
            disabled={recognizing || unpricedCount === 0}
            className={`${btnSecondary} w-full mt-1`}
            title="上網查官方原定價、新品價、二手行情，填入空白的參考價和查價筆記；售價不會動。每件約 10–20 秒，頁面要開著。"
          >
            {unpricedCount === 0 ? "都查過價了" : `AI 上網查價 ${unpricedCount} 件`}
          </button>
        )}
        {!picking && !pricing && (
          <button
            type="button"
            onClick={() => setPicking(true)}
            disabled={named.length === 0}
            className={`${btnSecondary} w-full mt-2`}
            title="只查勾選的商品，或複製「標題 售價」清單"
          >
            <ListIcon size={18} /> 勾選商品來查價或複製
          </button>
        )}
        {priceBatch && (
          <div className="mt-1 rounded-xl border border-line bg-surface p-3 text-sm flex flex-col gap-2">
            <p role="status" className="font-medium">
              {priceBatch.phase === "running" && `查價中 ${priceBatch.done + 1}／${priceBatch.total}`}
              {priceBatch.phase === "paused" && `已暫停，還有 ${priceBatch.rest.length} 件沒查`}
              {priceBatch.phase === "done" && `查完 ${priceBatch.total - priceBatch.failed.length} 件`}
              {priceBatch.failed.length > 0 && <span className="text-flaw">，{priceBatch.failed.length} 件失敗</span>}
            </p>
            <div aria-hidden className="h-1.5 rounded-full bg-sunken overflow-hidden">
              <div className="h-full bg-accent" style={{ width: `${(priceBatch.done / priceBatch.total) * 100}%` }} />
            </div>
            <div className="flex flex-wrap items-center gap-x-1">
              {pricing && (
                <button type="button" onClick={onPriceStop} className={btnText}>
                  停止
                </button>
              )}
              {priceBatch.phase === "paused" && (
                <button type="button" onClick={onPriceResume} disabled={recognizing} className={`${btnSecondary} !text-sm`}>
                  接著查
                </button>
              )}
              {priceBatch.phase === "done" && priceBatch.failed.length > 0 && (
                <button type="button" onClick={onPriceRetry} disabled={recognizing} className={`${btnSecondary} !text-sm`}>
                  重試失敗的
                </button>
              )}
              {!pricing && (
                <button type="button" onClick={onPriceDismiss} className={btnText}>
                  關閉
                </button>
              )}
            </div>
          </div>
        )}
        {suggestibleCount > 0 && !pricing && (
          <button
            type="button"
            onClick={onApplySuggested}
            className={`${btnText} w-full !text-accent`}
            title="把 AI 建議價填入還沒填售價的商品；已經填的不會動"
          >
            套用建議價到 {suggestibleCount} 件未定價商品
          </button>
        )}
      </div>

      <ul className="rounded-xl border border-line bg-surface overflow-hidden lg:border-0 lg:bg-transparent lg:rounded-none lg:overflow-visible lg:-mx-2.5 lg:flex lg:flex-col lg:gap-1">
        {products.map((p) => {
          const cover = photoById.get(p.photoIds[0]);
          const title = productTitle(p);
          const st = productStatus(p);
          const current = p.id === currentId;
          const ai = latestAiPrice(p.listing?.priceNote ?? "");
          const range = ai ? rangeText(ai) : "";
          return (
            <li key={p.id} className="flex items-center border-b border-line last:border-b-0 lg:border-b-0">
              {picking && (
                <label className="flex items-center justify-center w-11 min-h-11 flex-none">
                  <input
                    type="checkbox"
                    checked={checked.has(p.id) && !!title}
                    disabled={!title}
                    onChange={() => onToggleChecked(p.id)}
                    aria-label={`選 ${title || "尚未填寫的商品"}`}
                  />
                </label>
              )}
              <button
                type="button"
                onClick={() => onOpen(p.id)}
                aria-current={current || undefined}
                className={`flex-1 min-w-0 flex gap-3.5 lg:gap-3 p-3.5 lg:p-2.5 text-left lg:rounded-[10px] ${
                  current ? "lg:bg-surface lg:ring-1 lg:ring-line" : "lg:hover:bg-sunken/60"
                }`}
              >
                <span className="flex-none w-[88px] h-[88px] lg:w-[52px] lg:h-[52px] rounded-lg lg:rounded-md overflow-hidden bg-sunken">
                  {cover && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={cover.previewUrl} alt="" className="w-full h-full object-cover" />
                  )}
                </span>
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className={`line-clamp-2 lg:line-clamp-1 ${current ? "lg:font-semibold" : ""} font-semibold lg:font-medium ${title ? "" : "text-muted"}`}>
                    {title || "尚未填寫"}
                  </span>
                  <span className="lg:hidden text-sm text-muted">
                    {p.photoIds.length} 張{p.listing?.condition ? `，${p.listing.condition}` : ""}
                  </span>
                  {ai && (range || ai.suggested) && (
                    <span className="text-[13px] lg:text-xs text-muted tabular-nums">
                      {[range && `二手 ${range}`, ai.suggested && `建議 ${formatPrice(String(ai.suggested))}`]
                        .filter(Boolean)
                        .join("，")}
                    </span>
                  )}
                  <span className="mt-auto flex items-baseline justify-between gap-2 text-sm lg:text-[13px]">
                    <span className={st.warn ? "text-flaw font-medium" : "text-muted"}>{st.text}</span>
                    <span className="text-lg lg:text-[13px] font-semibold lg:font-medium tabular-nums">
                      {formatPrice(p.listing?.price ?? "")}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {picking && (
        <>
          {/* 手機：固定在分頁列上方，勾選時不用滑到清單最底下 */}
          <div className="lg:hidden h-14" />
          <div
            role="group"
            aria-label="勾選的商品"
            className="fixed z-20 inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] px-4 py-2 bg-surface border-t border-line flex flex-wrap items-center gap-1.5 lg:sticky lg:bottom-0 lg:inset-x-auto lg:px-0"
          >
            <button
              type="button"
              onClick={() => {
                onPriceChecked();
                setPicking(false);
                window.scrollTo(0, 0);
              }}
              disabled={count === 0 || recognizing || pricing}
              className={`${btnPrimary} !px-3 !text-sm`}
              title="上網查勾選的商品；查過的也會重查一次"
            >
              AI 查價 {count} 件
            </button>
            <button type="button" onClick={copy} disabled={count === 0} className={`${btnSecondary} !px-3 !text-sm`}>
              {copied ? "已複製" : "複製清單"}
            </button>
            <button type="button" onClick={onToggleAll} className={btnText}>
              {allOn ? "全不選" : "全選"}
            </button>
            <button type="button" onClick={() => setPicking(false)} className={btnText}>
              取消
            </button>
          </div>
        </>
      )}
      {!picking && (
        <div className="lg:border-t lg:border-line lg:pt-2">
          <button
            type="button"
            onClick={onExportCsv}
            className={`${btnSecondary} w-full !text-sm lg:!border-0 lg:!bg-transparent`}
            title="一個商品一列，可以用 Excel／Google 試算表打開"
          >
            <DownloadIcon /> 匯出 CSV
          </button>
        </div>
      )}
    </div>
  );
}
