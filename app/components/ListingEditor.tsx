"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { friendlyError } from "@/lib/error-text";
import {
  CATEGORIES,
  CONDITIONS,
  PHOTO_ROLES,
  PLATFORMS,
  SELLER_ONLY_FIELDS,
  SHIPPING_OPTIONS,
  emptyListing,
  formatPrice,
  latestAiPrice,
  rangeText,
  listingText,
  missingFields,
  normalizeListing,
  parsePrices,
  photoFileName,
  priceNoteText,
  priceRefFields,
  priceStats,
  saveSellerDefaults,
  searchQuery,
  today,
} from "@/lib/listing";
import {
  ACCENTS,
  renderProductImage,
  type ImageLayout,
  type ProductImageOptions,
} from "@/lib/product-image";
import { downloadBlob, makeZip, safeFileName } from "@/lib/zip";
import { CopyIcon, DownloadIcon, NextIcon, OutIcon, PrevIcon } from "./icons";
import { PhotoNumber } from "./PhotoTile";
import { PricePlot } from "./PricePlot";
import { btnPrimary, btnSecondary, btnText, cardCls, checkRow, inputCls } from "./ui";
import type {
  Listing,
  Photo,
  PhotoRole,
  PriceResponseBody,
  Product,
} from "@/lib/types";

const IMAGE_OPTS_KEY = "photo-demo:productImageOptions";

function loadImageOptions(): ProductImageOptions {
  const fallback: ProductImageOptions = { layout: "collage", showPrice: true, accent: ACCENTS[0].value };
  try {
    const raw = window.localStorage.getItem(IMAGE_OPTS_KEY);
    return raw ? { ...fallback, ...(JSON.parse(raw) as Partial<ProductImageOptions>) } : fallback;
  } catch {
    return fallback;
  }
}

function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className={cardCls}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 mb-3 -mt-1 min-h-8">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

type Tab = "info" | "price" | "publish";

export function ListingEditor({
  product,
  index,
  photos,
  onField,
  onPhoto,
  onReorder,
  onAiFill,
  askAi,
  onPrev,
  onNext,
  onClose,
  onZoom,
}: {
  product: Product;
  index: number;
  /** 依上架順序排好的照片（第 1 張是封面） */
  photos: Photo[];
  onField: <K extends keyof Listing>(key: K, value: Listing[K]) => void;
  onPhoto: (photoId: string, patch: { role?: PhotoRole; note?: string }) => void;
  onReorder: (photoIds: string[]) => void;
  onAiFill: (overwrite: boolean) => void;
  /** 呼叫 AI 的 API，會帶上目前選的模型 */
  askAi: <T>(url: string, body: object) => Promise<T>;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
  onZoom: (photoId: string) => void;
}) {
  const listing = normalizeListing(product.listing) ?? emptyListing();
  const edited = useMemo(() => new Set(product.editedFields ?? []), [product.editedFields]);
  const aiRunning = product.infoStatus === "running" || product.priceStatus === "running";
  const missing = missingFields(listing);

  /** 電腦版「資料」和「價格」並排在同一頁；手機分開 */
  const [tab, setTab] = useState<Tab>("info");
  const changeTab = (t: Tab) => {
    setTab(t);
    window.scrollTo(0, 0);
  };

  /** AI 填的欄位標示「AI」，提醒要確認 */
  const aiFilled = (k: keyof Listing) => {
    const v = listing[k];
    const filled = Array.isArray(v) ? v.length > 0 : String(v).trim() !== "";
    return filled && !edited.has(k) && !SELLER_ONLY_FIELDS.includes(k);
  };

  const label = (text: string, k?: keyof Listing, hint?: string) => (
    <span className="flex justify-between gap-2 mb-1.5 text-[13px] text-muted">
      <span>{text}</span>
      <span className="text-right">
        {hint}
        {k && aiFilled(k) && (
          <span title="AI 填的，請確認" className="ml-1.5">
            AI
          </span>
        )}
      </span>
    </span>
  );

  const text = (k: keyof Listing, labelText: string, opts?: { placeholder?: string; hint?: string; numeric?: boolean }) => (
    <label className="block min-w-0">
      {label(labelText, k, opts?.hint)}
      <input
        className={inputCls}
        value={listing[k] as string}
        inputMode={opts?.numeric ? "numeric" : undefined}
        placeholder={opts?.placeholder}
        onChange={(e) => onField(k, e.target.value as never)}
      />
    </label>
  );

  // ---------- 標籤（hashtag）：打字時先存草稿，離開欄位才拆成陣列 ----------
  const [tagDraft, setTagDraft] = useState<string | null>(null);
  useEffect(() => setTagDraft(null), [product.id]);
  const tagText = tagDraft ?? listing.hashtags.map((t) => `#${t}`).join(" ");
  const commitTags = () => {
    if (tagDraft === null) return;
    onField(
      "hashtags",
      tagDraft
        .split(/[\s,，、]+/)
        .map((t) => t.replace(/^#+/, "").trim())
        .filter(Boolean)
        .filter((t, i, a) => a.indexOf(t) === i)
    );
    setTagDraft(null);
  };

  // ---------- 照片對照 ----------
  const move = (from: number, to: number) => {
    if (to < 0 || to >= photos.length) return;
    const ids = photos.map((p) => p.id);
    const [x] = ids.splice(from, 1);
    ids.splice(to, 0, x);
    onReorder(ids);
  };
  /** 拖曳排序（電腦）；手機用照片下方的按鈕 */
  const [dragFrom, setDragFrom] = useState<number | null>(null);

  // ---------- 查價 ----------
  const defaultQuery = searchQuery(listing);
  const [query, setQuery] = useState<string | null>(null);
  const [addUsed, setAddUsed] = useState(true);
  const [aiPrice, setAiPrice] = useState<PriceResponseBody | null>(null);
  const [aiPriceBusy, setAiPriceBusy] = useState(false);
  const [aiPriceErr, setAiPriceErr] = useState<string | null>(null);
  // 查價要 10–20 秒，期間可能已經換到別的商品：結果只給當初那一件
  const productIdRef = useRef(product.id);
  useEffect(() => {
    productIdRef.current = product.id;
    setQuery(null);
    setAiPrice(null);
    setAiPriceErr(null);
    setAiPriceBusy(false);
  }, [product.id]);
  const q = (query ?? defaultQuery).trim();
  const refPrices = parsePrices(listing.priceRefs);
  const stats = priceStats(refPrices);
  /** 查價筆記裡最近一次 AI 行情（整批查價的結果） */
  const noted = latestAiPrice(listing.priceNote);

  const askAiPrice = async () => {
    if (!q || aiPriceBusy) return;
    setAiPriceBusy(true);
    setAiPriceErr(null);
    const pid = product.id;
    try {
      const res = await askAi<PriceResponseBody>("/api/price", {
        query: q,
        condition: listing.condition || undefined,
      });
      if (pid === productIdRef.current) setAiPrice(res);
    } catch (e) {
      if (pid === productIdRef.current) setAiPriceErr(friendlyError(e, "ai"));
    } finally {
      if (pid === productIdRef.current) setAiPriceBusy(false);
    }
  };

  /** 把 AI 查到的官方原定價（年份）、目前新品價（查詢日期）填進參考價欄位 */
  const applyAiRefs = () => {
    if (!aiPrice) return;
    for (const [k, v] of Object.entries(priceRefFields(aiPrice)) as [keyof Listing, never][]) {
      onField(k, v);
    }
  };

  const saveAiPriceNote = () => {
    if (!aiPrice) return;
    onField(
      "priceNote",
      [listing.priceNote.trim(), priceNoteText(aiPrice, q)].filter(Boolean).join("\n\n")
    );
  };

  // ---------- 商品圖 ----------
  const [imgOpts, setImgOpts] = useState<ProductImageOptions>(() =>
    typeof window === "undefined" ? { layout: "collage", showPrice: true, accent: ACCENTS[0].value } : loadImageOptions()
  );
  const changeImgOpts = (patch: Partial<ProductImageOptions>) => {
    setImgOpts((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(IMAGE_OPTS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [imgErr, setImgErr] = useState<string | null>(null);
  const imgBlobRef = useRef<Blob | null>(null);
  const imgUrlRef = useRef<string | null>(null);

  // 換商品時不要留著上一件的圖
  useEffect(() => {
    setImgUrl(null);
    setImgErr(null);
  }, [product.id]);

  // 只在「上架」分頁畫預覽；資料或照片變動後稍等一下再重畫
  const showImage = tab === "publish";
  const imageKey = JSON.stringify([
    showImage, product.id,
    photos.map((p) => [p.id, p.role, p.note]),
    listing.title, listing.name, listing.brand, listing.model, listing.size, listing.color,
    listing.condition, listing.conditionNote, listing.accessories, listing.price, listing.originalPrice,
    imgOpts,
  ]);
  useEffect(() => {
    // 舊圖先作廢，避免重畫前按下載拿到舊資料
    imgBlobRef.current = null;
    if (!showImage || photos.length === 0) return;
    let cancelled = false;
    const t = setTimeout(() => {
      renderProductImage(photos, listing, imgOpts)
        .then((blob) => {
          if (cancelled) return;
          imgBlobRef.current = blob;
          setImgErr(null);
          if (imgUrlRef.current) URL.revokeObjectURL(imgUrlRef.current);
          imgUrlRef.current = URL.createObjectURL(blob);
          setImgUrl(imgUrlRef.current);
        })
        .catch((e) => !cancelled && setImgErr(friendlyError(e, "image")));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageKey]);
  useEffect(
    () => () => {
      if (imgUrlRef.current) URL.revokeObjectURL(imgUrlRef.current);
    },
    []
  );

  const baseName = safeFileName(listing.title || listing.name || `商品${index + 1}`);

  const downloadImage = async () => {
    try {
      const blob = imgBlobRef.current ?? (await renderProductImage(photos, listing, imgOpts));
      downloadBlob(blob, `${baseName}_商品圖.jpg`);
    } catch (e) {
      setImgErr(friendlyError(e, "image"));
    }
  };

  // ---------- 輸出 ----------
  const fullText = listingText(listing, photos);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (what: string, value: string) => {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 1500);
    } catch {
      window.prompt("無法自動複製，請手動複製以下內容：", value);
    }
  };

  const [zipping, setZipping] = useState(false);
  const downloadPackage = async () => {
    setZipping(true);
    try {
      const entries = [];
      try {
        const img = await renderProductImage(photos, listing, imgOpts);
        entries.push({ name: "00_商品圖.jpg", data: img });
      } catch {
        // 商品圖失敗就只打包照片
      }
      photos.forEach((p, i) => entries.push({ name: photoFileName(p, i + 1), data: p.file }));
      entries.push({
        name: "上架資料.txt",
        data: `標題：${listing.title}\n分類：${listing.category}\n售價：${formatPrice(listing.price) || "未定"}\n\n${fullText}\n`,
      });
      downloadBlob(await makeZip(entries), `${baseName}.zip`);
    } finally {
      setZipping(false);
    }
  };

  const [savedDefault, setSavedDefault] = useState(false);
  const priceYear = Number(listing.officialPriceYear);
  const priceAge = priceYear >= 1950 ? new Date().getFullYear() - priceYear : 0;

  // ---------- 畫面 ----------
  const needsFill = product.infoStatus !== "done" && !listing.title.trim();
  const statusText = aiRunning
    ? product.infoStatus === "running"
      ? "AI 看照片填資料中…"
      : "AI 上網查行情中…"
    : missing.length === 0
    ? "資料齊全，可以上架"
    : `還缺${missing.join("、")}`;
  const status = (
    <p role="status" className={`text-sm lg:text-[15px] ${!aiRunning && missing.length > 0 ? "text-flaw font-medium" : "text-muted"}`}>
      {statusText}
    </p>
  );
  const title = listing.title || listing.name || "尚未填寫";
  const iconBtn = "w-11 h-11 flex-none flex items-center justify-center rounded-lg disabled:opacity-25";
  /** 手機一次只看一個分頁，電腦「資料」「價格」一起看 */
  const infoCls = tab === "info" ? "" : "hidden lg:flex";
  const priceCls = tab === "price" ? "" : "hidden lg:flex";
  const tabBtn = (t: Tab, labelText: string) => (
    <button
      type="button"
      onClick={() => changeTab(t)}
      aria-current={tab === t ? "page" : undefined}
      className={`flex-1 min-h-[46px] border-b-3 ${tab === t ? "border-ink font-semibold" : "border-transparent text-muted font-medium"}`}
    >
      {labelText}
    </button>
  );
  const segBtn = (on: boolean, onClick: () => void, labelText: string) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`min-h-11 px-4 rounded-[7px] text-[15px] ${on ? "bg-surface font-semibold shadow-sm" : "text-muted font-medium"}`}
    >
      {labelText}
    </button>
  );

  return (
    <div className="flex flex-col pb-28 lg:pb-0">
      {/* 手機頁首 */}
      <div className="lg:hidden sticky top-0 z-20 bg-surface border-b border-line">
        <div className="flex items-center gap-0.5 px-1.5 pt-2">
          <button type="button" onClick={onClose} className={iconBtn} aria-label="回商品清單">
            <PrevIcon size={20} />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-semibold leading-snug truncate">{title}</h1>
            {status}
          </div>
          <button type="button" onClick={onPrev} disabled={!onPrev} className={`${iconBtn} rotate-90`} aria-label="上一件商品">
            <PrevIcon size={20} />
          </button>
          <button type="button" onClick={onNext} disabled={!onNext} className={`${iconBtn} rotate-90`} aria-label="下一件商品">
            <NextIcon size={20} />
          </button>
        </div>
        <nav aria-label="這件商品" className="flex px-4">
          {tabBtn("info", "資料")}
          {tabBtn("price", "價格")}
          {tabBtn("publish", "上架")}
        </nav>
      </div>

      {/* 電腦標題 */}
      <div className="hidden lg:flex items-center justify-between gap-6 mb-6">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-snug">{title}</h1>
          {status}
        </div>
        <nav aria-label="這件商品" className="flex-none flex gap-1 p-1 rounded-[10px] bg-sunken">
          {segBtn(tab !== "publish", () => changeTab("info"), "資料與價格")}
          {segBtn(tab === "publish", () => changeTab("publish"), "上架")}
        </nav>
      </div>

      <div className="px-4 pt-4 lg:p-0 flex flex-col gap-5 lg:gap-6">
        {(product.infoStatus === "error" || product.priceStatus === "error") && (
          <div role="alert" className="rounded-xl border border-flaw px-4 py-3 text-sm text-flaw">
            {product.infoStatus === "error" && <p>AI 填寫失敗：{product.infoError}</p>}
            {product.priceStatus === "error" && <p>查行情失敗：{product.priceError}</p>}
          </div>
        )}

        {tab !== "publish" ? (
          <>
            <div className="flex flex-col gap-5 lg:gap-6 xl:grid xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start">
              {/* ================= 照片、基本資料、品相 ================= */}
              <div className={`flex flex-col gap-5 lg:gap-6 min-w-0 ${infoCls}`}>
                {needsFill && (
                  <button type="button" onClick={() => onAiFill(false)} disabled={aiRunning} className={`${btnPrimary} w-full`}>
                    {aiRunning ? statusText : "AI 看照片填寫"}
                  </button>
                )}

                <Card title="照片" right={<span className="text-[13px] text-muted">照這個順序上架，第 1 張是封面</span>}>
                  <ol className="flex gap-3 overflow-x-auto -mx-4 px-4 pb-1 sm:mx-0 sm:px-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(136px,1fr))] sm:overflow-visible">
                    {photos.map((p, i) => {
                      const defect = p.role === "瑕疵";
                      return (
                        <li
                          key={p.id}
                          draggable
                          onDragStart={(e) => {
                            // 在輸入框裡拖曳是選字，不是排序
                            if ((e.target as HTMLElement).closest("input,select")) return e.preventDefault();
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", String(i));
                            setDragFrom(i);
                          }}
                          onDragOver={(e) => dragFrom !== null && e.preventDefault()}
                          onDrop={(e) => {
                            if (dragFrom === null) return;
                            e.preventDefault();
                            move(dragFrom, i);
                            setDragFrom(null);
                          }}
                          onDragEnd={() => setDragFrom(null)}
                          className={`flex-none w-[148px] sm:w-auto min-w-0 flex flex-col gap-2 ${dragFrom === i ? "opacity-40" : ""}`}
                        >
                          <button
                            type="button"
                            onClick={() => onZoom(p.id)}
                            className="relative block aspect-square rounded-lg overflow-hidden bg-sunken sm:cursor-grab"
                            aria-label={`放大第 ${i + 1} 張`}
                            title="點一下放大，拖曳排序"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={p.previewUrl} alt={p.name} draggable={false} className="w-full h-full object-cover" />
                            <span className="absolute left-2 top-2 flex items-center gap-1.5">
                              <PhotoNumber n={i + 1} defect={defect} />
                              {i === 0 && (
                                <span className="h-5 px-1.5 rounded-[5px] bg-surface text-xs font-semibold flex items-center">封面</span>
                              )}
                            </span>
                          </button>
                          <select
                            value={p.role ?? ""}
                            onChange={(e) => onPhoto(p.id, { role: e.target.value as PhotoRole })}
                            className={`${inputCls} !px-2 ${defect ? "!text-flaw font-semibold" : p.role ? "" : "!text-muted"}`}
                            aria-label={`第 ${i + 1} 張拍的是`}
                          >
                            <option value="" disabled>
                              這張拍的是…
                            </option>
                            {PHOTO_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                          <input
                            className={`${inputCls} !px-2`}
                            value={p.note ?? ""}
                            aria-label={`第 ${i + 1} 張說明`}
                            placeholder={defect ? "例：左下角刮痕" : "補充說明"}
                            onChange={(e) => onPhoto(p.id, { note: e.target.value })}
                          />
                          <div className="flex items-center justify-between -mt-1">
                            <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} className="w-9 h-9 flex items-center justify-center text-muted disabled:opacity-25" aria-label={`第 ${i + 1} 張往前`}>
                              <PrevIcon />
                            </button>
                            {i > 0 && (
                              <button type="button" onClick={() => move(i, 0)} className="min-h-9 px-1 text-[13px] text-accent whitespace-nowrap">
                                設為封面
                              </button>
                            )}
                            <button type="button" onClick={() => move(i, i + 1)} disabled={i === photos.length - 1} className="w-9 h-9 flex items-center justify-center text-muted disabled:opacity-25" aria-label={`第 ${i + 1} 張往後`}>
                              <NextIcon />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </Card>

                <Card
                  title="基本資料"
                  right={
                    !needsFill && (
                      <span className="flex -mr-2">
                        <button type="button" onClick={() => onAiFill(false)} disabled={aiRunning} className={btnText} title="AI 看照片，只填空白欄位">
                          AI 補空白
                        </button>
                        <button
                          type="button"
                          onClick={() => onAiFill(true)}
                          disabled={aiRunning}
                          className={btnText}
                          title="AI 重新判斷，覆蓋 AI 填過的欄位；你手動改過的欄位和照片標記會保留"
                        >
                          重新填寫
                        </button>
                      </span>
                    )
                  }
                >
                  <div className="flex flex-col gap-4">
                    <label className="block">
                      {label("上架標題", "title", `${listing.title.length} 字，建議 40 字內`)}
                      <input
                        className={inputCls}
                        value={listing.title}
                        placeholder="例：大同電鍋 10人份 綠色 近全新"
                        onChange={(e) => onField("title", e.target.value)}
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-4">
                      {text("name", "品名", { placeholder: "例：電鍋" })}
                      <label className="block min-w-0">
                        {label("分類", "category")}
                        <select className={inputCls} value={listing.category} onChange={(e) => onField("category", e.target.value)}>
                          <option value="">請選擇</option>
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </label>
                      {text("brand", "品牌", { placeholder: "例：大同" })}
                      {text("model", "型號／系列", { placeholder: "例：TAC-10L" })}
                      {text("size", "尺寸／規格", { placeholder: "例：10人份、M" })}
                      {text("color", "顏色")}
                      {text("material", "材質")}
                      {text("quantity", "數量", { numeric: true })}
                    </div>
                  </div>
                </Card>

                <Card title="品相" right={aiFilled("condition") && <span className="text-[13px] text-muted" title="AI 填的，請確認">AI</span>}>
                  <div className="flex flex-wrap gap-2">
                    {CONDITIONS.map((c) => {
                      const on = listing.condition === c.value;
                      return (
                        <button
                          key={c.value}
                          type="button"
                          onClick={() => onField("condition", on ? "" : c.value)}
                          aria-pressed={on}
                          title={c.hint}
                          className={`min-h-11 px-3.5 rounded-lg border text-[15px] ${
                            on ? "bg-ink text-on-ink border-ink font-medium" : "bg-surface border-edge"
                          }`}
                        >
                          {c.value}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2 mb-4 text-sm text-muted">
                    {CONDITIONS.find((c) => c.value === listing.condition)?.hint ?? "選一個最接近的狀況"}
                  </p>
                  <label className="block">
                    {label("品相說明", "conditionNote")}
                    <textarea
                      className={`${inputCls} block min-h-[72px]`}
                      value={listing.conditionNote}
                      placeholder="例：鍋蓋邊緣輕微刮痕，內鍋無損"
                      onChange={(e) => onField("conditionNote", e.target.value)}
                    />
                  </label>
                  {photos.some((p) => p.role === "瑕疵") && (
                    <ul className="mt-2.5 space-y-1 text-sm text-flaw">
                      {photos.map(
                        (p, i) =>
                          p.role === "瑕疵" && (
                            <li key={p.id} className="flex items-center gap-1.5">
                              瑕疵請見第
                              <PhotoNumber n={i + 1} defect />
                              張{p.note?.trim() ? `，${p.note.trim()}` : ""}
                            </li>
                          )
                      )}
                    </ul>
                  )}
                  <div className="mt-4">{text("accessories", "附件", { placeholder: "例：原廠盒、說明書、充電線" })}</div>
                </Card>
              </div>

              {/* ================= 價格、交易方式 ================= */}
              <div className="contents xl:flex xl:flex-col xl:gap-6 xl:min-w-0">
                <div className={`flex flex-col gap-5 lg:gap-6 min-w-0 ${priceCls}`}>
                  <section className={cardCls}>
                    <label className="block">
                      <span className="text-[17px] font-semibold">售價</span>
                      <span className="mt-1 mb-3.5 flex items-baseline gap-1.5 border-b-2 border-ink text-4xl font-semibold">
                        <span aria-hidden>$</span>
                        <input
                          className="w-full min-w-0 bg-transparent py-1 outline-none placeholder:text-muted/60 tabular-nums"
                          value={listing.price}
                          inputMode="numeric"
                          placeholder="0"
                          onChange={(e) => onField("price", e.target.value)}
                        />
                      </span>
                    </label>
                    {stats && (
                      <>
                        <PricePlot prices={refPrices} />
                        <button
                          type="button"
                          onClick={() => onField("price", String(stats.suggested))}
                          disabled={listing.price === String(stats.suggested)}
                          className={`${btnPrimary} w-full mt-3`}
                        >
                          {listing.price === String(stats.suggested) ? "已套用" : "套用"} {formatPrice(String(stats.suggested))}
                        </button>
                      </>
                    )}
                    {noted && (rangeText(noted) || noted.suggested) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="text-muted">
                          AI 查到的二手行情 {rangeText(noted) || "不明"}
                        </span>
                        {noted.suggested && (
                          <button
                            type="button"
                            onClick={() => onField("price", String(noted.suggested))}
                            disabled={listing.price === String(noted.suggested)}
                            className={`${btnSecondary} !text-sm`}
                          >
                            套用建議價 {formatPrice(String(noted.suggested))}
                          </button>
                        )}
                      </div>
                    )}
                    <div className="mt-5 grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
                      <label className="block min-w-0">
                        {label("查到的二手價")}
                        <input
                          className={inputCls}
                          value={listing.priceRefs}
                          placeholder="例：600 750 800"
                          onChange={(e) => {
                            onField("priceRefs", e.target.value);
                            if (!listing.priceRefsDate && e.target.value.trim()) onField("priceRefsDate", today());
                          }}
                        />
                      </label>
                      <label className="block min-w-0">
                        {label("查詢日期")}
                        <input
                          className={`${inputCls} !px-2`}
                          type="date"
                          value={listing.priceRefsDate}
                          onChange={(e) => onField("priceRefsDate", e.target.value)}
                        />
                      </label>
                    </div>
                  </section>

                  <Card title="查行情">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <input
                        className={`${inputCls} !w-auto flex-1 basis-40`}
                        value={query ?? defaultQuery}
                        aria-label="搜尋字"
                        placeholder="品牌 + 型號／品名"
                        onChange={(e) => setQuery(e.target.value)}
                      />
                      <label className={checkRow} title="只加在二手平台">
                        <input type="checkbox" checked={addUsed} onChange={(e) => setAddUsed(e.target.checked)} />
                        加「二手」
                      </label>
                    </div>
                    <div className="mt-1.5">
                      {(
                        [
                          ["二手", (k: string) => k === "used"],
                          ["新品", (k: string) => k !== "used"],
                        ] as const
                      ).map(([group, match]) => (
                        <div key={group} className="flex gap-3 text-sm">
                          <span className="flex-none self-start min-h-11 flex items-center text-[13px] text-muted">{group}</span>
                          <div className="flex flex-wrap gap-x-3.5">
                            {PLATFORMS.filter((p) => match(p.kind)).map((p) => (
                              <a
                                key={p.id}
                                href={q ? p.url(addUsed && p.kind !== "new" ? `${q} 二手` : q) : undefined}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-disabled={!q}
                                className={`inline-flex items-center gap-0.5 min-h-11 text-accent underline underline-offset-2 ${q ? "" : "opacity-40"}`}
                              >
                                {p.label.replace("（新品）", "")}
                                <OutIcon size={14} />
                              </a>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    <button type="button" onClick={askAiPrice} disabled={!q || aiPriceBusy} className={`${btnSecondary} w-full mt-1.5`}>
                      {aiPriceBusy ? "AI 查詢中，約 10–20 秒…" : "AI 上網查行情"}
                    </button>
                    {aiPriceErr && <p className="mt-2 text-sm text-flaw">查行情失敗：{aiPriceErr}</p>}
                    {aiPrice && (
                      <div className="mt-4 pt-4 border-t border-line space-y-3 text-sm">
                        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 tabular-nums">
                          <dt className="text-muted">官方原定價</dt>
                          <dd className="font-semibold">
                            {aiPrice.officialPrice ? formatPrice(String(aiPrice.officialPrice)) : "查不到"}
                            {aiPrice.officialPriceYear && `（${aiPrice.officialPriceYear} 年）`}
                          </dd>
                          <dt className="text-muted">目前新品價</dt>
                          <dd className="font-semibold">
                            {aiPrice.newPrice ? formatPrice(String(aiPrice.newPrice)) : aiPrice.discontinued ? "已停產" : "查不到"}
                          </dd>
                          {(aiPrice.low || aiPrice.high) && (
                            <>
                              <dt className="text-muted">二手行情</dt>
                              <dd className="font-semibold">
                                {aiPrice.low ? formatPrice(String(aiPrice.low)) : "?"}–{aiPrice.high ? formatPrice(String(aiPrice.high)) : "?"}
                              </dd>
                            </>
                          )}
                        </dl>
                        <p className="leading-relaxed">{aiPrice.summary}</p>
                        {aiPrice.sources.length > 0 && (
                          <ul className="space-y-1">
                            {aiPrice.sources.map((s) => (
                              <li key={s.uri} className="truncate">
                                <a href={s.uri} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">
                                  {s.title || s.uri}
                                </a>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {aiPrice.suggested && (
                            <button type="button" onClick={() => onField("price", String(aiPrice.suggested))} className={`${btnSecondary} !text-sm`}>
                              套用建議價 {formatPrice(String(aiPrice.suggested))}
                            </button>
                          )}
                          {(aiPrice.officialPrice || aiPrice.newPrice || aiPrice.discontinued) && (
                            <button type="button" onClick={applyAiRefs} className={`${btnSecondary} !text-sm`} title="原定價＋年份、新品價＋日期">
                              填入參考價
                            </button>
                          )}
                          <button type="button" onClick={saveAiPriceNote} className={`${btnSecondary} !text-sm`}>
                            存到查價筆記
                          </button>
                        </div>
                        <p className="text-[13px] text-muted">{aiPrice.checkedAt} 查詢，僅供參考，請點來源確認。</p>
                      </div>
                    )}
                    <label className="block mt-4">
                      {label("查價筆記")}
                      <textarea
                        className={`${inputCls} block min-h-[72px]`}
                        value={listing.priceNote}
                        placeholder="例：蝦皮同款含盒 $800 左右"
                        onChange={(e) => onField("priceNote", e.target.value)}
                      />
                    </label>
                  </Card>

                  <Card title="參考價">
                    <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-x-3 gap-y-4">
                      {text("officialPrice", "官方原定價", { numeric: true, placeholder: "$" })}
                      {text("officialPriceYear", "定價年份", { numeric: true, placeholder: "例：2021" })}
                      {text("newPrice", "目前新品價", { numeric: true, placeholder: listing.discontinued ? "已停產" : "$" })}
                      <label className="block min-w-0">
                        {label("查詢日期")}
                        <input
                          className={`${inputCls} !px-2`}
                          type="date"
                          value={listing.newPriceDate}
                          onChange={(e) => onField("newPriceDate", e.target.value)}
                        />
                      </label>
                    </div>
                    <label className={`${checkRow} mt-1`}>
                      <input type="checkbox" checked={listing.discontinued} onChange={(e) => onField("discontinued", e.target.checked)} />
                      已停產，買不到新品
                    </label>
                    {priceAge >= 2 && (
                      <p className="text-[13px] text-flaw">原定價是 {priceAge} 年前的價格，買家可能會拿新品價比較</p>
                    )}
                    <div className="mt-4 pt-4 border-t border-line grid grid-cols-2 gap-3">
                      {text("originalPrice", "刊登的原價", { numeric: true, placeholder: "$" })}
                      {text("purchased", "購入時間", { placeholder: "例：2022 年" })}
                    </div>
                    {(formatPrice(listing.officialPrice) || formatPrice(listing.newPrice)) && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {(
                          [
                            ["用官方原定價", listing.officialPrice],
                            ["用目前新品價", listing.newPrice],
                          ] as const
                        ).map(
                          ([t, v]) =>
                            formatPrice(v) && (
                              <button
                                key={t}
                                type="button"
                                onClick={() => onField("originalPrice", v)}
                                aria-pressed={listing.originalPrice === v}
                                className={`${btnSecondary} !text-sm ${listing.originalPrice === v ? "!border-ink" : ""}`}
                              >
                                {t} {formatPrice(v)}
                              </button>
                            )
                        )}
                      </div>
                    )}
                  </Card>
                </div>

                <div className={`flex flex-col min-w-0 ${infoCls}`}>
                  <Card title="交易方式">
                    <div className="grid grid-cols-2 -mt-1">
                      {SHIPPING_OPTIONS.map((s) => (
                        <label key={s} className={checkRow}>
                          <input
                            type="checkbox"
                            checked={listing.shipping.includes(s)}
                            onChange={(e) =>
                              onField(
                                "shipping",
                                e.target.checked
                                  ? SHIPPING_OPTIONS.filter((o) => o === s || listing.shipping.includes(o))
                                  : listing.shipping.filter((o) => o !== s)
                              )
                            }
                          />
                          {s}
                        </label>
                      ))}
                    </div>
                    {listing.shipping.includes("面交") && (
                      <div className="mt-2">{text("meetup", "面交地點", { placeholder: "例：捷運古亭站、平日晚上" })}</div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        saveSellerDefaults(listing);
                        setSavedDefault(true);
                        setTimeout(() => setSavedDefault(false), 1500);
                      }}
                      className={`${btnText} !text-accent -ml-2 mt-1 -mb-2`}
                      title="之後新的商品會帶入這組交易方式與面交地點"
                    >
                      {savedDefault ? "已記住，新商品會自動帶入" : "記住為預設"}
                    </button>
                  </Card>
                </div>
              </div>
            </div>

            <div className={`flex flex-col ${infoCls}`}>
              <Card title="描述與標籤">
                <div className="flex flex-col gap-4 xl:grid xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:gap-6">
                  <label className="block">
                    {label("商品描述", "description")}
                    <textarea
                      className={`${inputCls} block min-h-28`}
                      value={listing.description}
                      placeholder="特色、使用狀況、適合誰"
                      onChange={(e) => onField("description", e.target.value)}
                    />
                  </label>
                  <label className="block">
                    {label("標籤", "hashtags", "空格分隔")}
                    <input
                      className={inputCls}
                      value={tagText}
                      placeholder="#大同電鍋 #二手家電"
                      onChange={(e) => setTagDraft(e.target.value)}
                      onBlur={commitTags}
                    />
                  </label>
                </div>
              </Card>
            </div>
          </>
        ) : (
          /* ================= 上架 ================= */
          <div className="flex flex-col gap-5 lg:gap-8 xl:grid xl:grid-cols-2 xl:items-start">
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[17px] font-semibold">商品圖</h2>
                <button type="button" onClick={downloadImage} disabled={!imgUrl} className={`${btnText} -mr-2`}>
                  <DownloadIcon /> 下載 1080×1080
                </button>
              </div>
              <div className="aspect-square w-full max-w-[640px] border border-line bg-surface flex items-center justify-center overflow-hidden">
                {imgUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={imgUrl} alt="商品圖預覽" className="w-full h-full object-contain" />
                ) : (
                  <span className="text-sm text-muted">{imgErr ? `產生失敗：${imgErr}` : "產生中…"}</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <div role="group" aria-label="版型" className="flex gap-1 p-[3px] rounded-[9px] bg-sunken">
                  {(
                    [
                      ["collage", "拼貼"],
                      ["single", "單張"],
                    ] as [ImageLayout, string][]
                  ).map(([v, t]) => (
                    <span key={v}>{segBtn(imgOpts.layout === v, () => changeImgOpts({ layout: v }), t)}</span>
                  ))}
                </div>
                <label className={checkRow}>
                  <input type="checkbox" checked={imgOpts.showPrice} onChange={(e) => changeImgOpts({ showPrice: e.target.checked })} />
                  顯示價格
                </label>
                <div className="flex -ml-2.5">
                  {ACCENTS.map((a) => (
                    <button
                      key={a.value}
                      type="button"
                      onClick={() => changeImgOpts({ accent: a.value })}
                      aria-pressed={imgOpts.accent === a.value}
                      aria-label={`主色 ${a.label}`}
                      className="w-11 h-11 flex items-center justify-center"
                    >
                      <span
                        className={`w-6 h-6 rounded-full border border-edge ${
                          imgOpts.accent === a.value ? "ring-2 ring-offset-2 ring-ink ring-offset-ground" : ""
                        }`}
                        style={{ background: a.value }}
                      />
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <div className="flex flex-col gap-5 min-w-0">
              <section className={cardCls}>
                <button type="button" onClick={downloadPackage} disabled={zipping} className={`${btnPrimary} w-full min-h-[52px]`}>
                  <DownloadIcon /> {zipping ? "打包中…" : "下載上架包"}
                </button>
                <ul className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-muted">
                  <li>00_商品圖.jpg</li>
                  {photos.map((p, i) => (
                    <li key={p.id} className={`truncate ${p.role === "瑕疵" ? "text-flaw" : ""}`}>
                      {photoFileName(p, i + 1)}
                    </li>
                  ))}
                  <li>上架資料.txt</li>
                </ul>
              </section>
              <section className={`${cardCls} flex flex-wrap items-center gap-3`}>
                <p className={`flex-1 basis-44 font-semibold break-words ${listing.title.trim() ? "" : "text-muted"}`}>
                  {listing.title.trim() || "還沒有標題"}
                </p>
                <button
                  type="button"
                  onClick={() => copy("title", listing.title)}
                  disabled={!listing.title.trim()}
                  className={`${btnSecondary} !hidden lg:!inline-flex min-w-32`}
                >
                  <CopyIcon /> {copied === "title" ? "已複製" : "複製標題"}
                </button>
              </section>
              <Card
                title="描述全文"
                right={
                  <button type="button" onClick={() => copy("text", fullText)} disabled={!fullText.trim()} className={`${btnSecondary} !hidden lg:!inline-flex min-w-40`}>
                    <CopyIcon /> {copied === "text" ? "已複製" : "複製描述全文"}
                  </button>
                }
              >
                <p className="whitespace-pre-wrap break-words text-[15px] lg:text-sm leading-relaxed">{fullText || "還沒有內容"}</p>
              </Card>
            </div>
          </div>
        )}
      </div>

      {/* 手機底部：下一步 */}
      <div className="lg:hidden fixed z-30 bottom-0 inset-x-0 bg-surface border-t border-line px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex gap-2.5">
        {tab === "info" && (
          <button type="button" onClick={() => changeTab("price")} className={`${btnPrimary} flex-1`}>
            下一步：定價
          </button>
        )}
        {tab === "price" && (
          <button type="button" onClick={() => changeTab("publish")} className={`${btnPrimary} flex-1`}>
            下一步：上架
          </button>
        )}
        {tab === "publish" && (
          <>
            <button type="button" onClick={() => copy("title", listing.title)} disabled={!listing.title.trim()} className={`${btnSecondary} flex-1 !px-2`}>
              {copied === "title" ? "已複製" : "複製標題"}
            </button>
            <button type="button" onClick={() => copy("text", fullText)} disabled={!fullText.trim()} className={`${btnPrimary} flex-[1.4] !px-2`}>
              <CopyIcon /> {copied === "text" ? "已複製" : "複製描述全文"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
