"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compressImage, type CompressedImage } from "@/lib/compress";
import { isModelIssue, isSearchQuota, postJsonWithRetry } from "@/lib/api";
import { friendlyError } from "@/lib/error-text";
import {
  clearWorkspace,
  deletePhotoFile,
  loadWorkspace,
  saveMeta,
  savePhotoFiles,
} from "@/lib/photo-store";
import {
  emptyListing,
  formatPrice,
  listingsCsv,
  loadSellerDefaults,
  applyAutoPrice,
  latestAiPrice,
  mergeAiListing,
  needsPrice,
  normalizeListing,
  searchQuery,
} from "@/lib/listing";
import { downloadBlob } from "@/lib/zip";
import {
  fileKey,
  fromDataTransfer,
  fromFileList,
  sortImported,
  type ImportedFile,
} from "@/lib/files";
import type {
  GroupResponseBody,
  Listing,
  ModelsResponseBody,
  Photo,
  PhotoRole,
  PriceResponseBody,
  Product,
  RecognizeResponseBody,
} from "@/lib/types";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ListingEditor } from "./components/ListingEditor";
import { SyncPanel } from "./components/SyncPanel";
import { syncKeyEnabled, useSync } from "./useSync";
import { ModelPicker } from "./components/ModelPicker";
import { PhotoTile } from "./components/PhotoTile";
import { ProductCard } from "./components/ProductCard";
import { ProductList, productTitle, type PriceBatch } from "./components/ProductList";
import { CameraIcon, FolderIcon, GridIcon, ImageIcon, ListIcon, NextIcon } from "./components/icons";
import { btnPrimary, btnSecondary, btnText, checkRow } from "./components/ui";

/** AI 分組：每張縮成 512px 送出，夠判斷外觀又省流量 */
const GROUP_DIM = 512;
const GROUP_QUALITY = 0.7;
/** 一次 API 呼叫最多幾張；更多則分批，批次邊界的商品會帶到下一批重新配對 */
const GROUP_MAX_PER_CALL = 24;
/** 每次呼叫 base64 總量上限（Vercel request body 上限約 4.5MB） */
const GROUP_BYTE_BUDGET = 3_000_000;
/** AI 填上架資料：每個商品最多送幾張、尺寸（每張都要標記角色，所以送多一點） */
const RECOG_DIM = 1024;
const RECOG_QUALITY = 0.8;
const RECOG_MAX_PHOTOS = 10;

const AUTO_GROUP_KEY = "photo-demo:autoGroupOnImport";
const AUTO_PRICE_KEY = "photo-demo:autoPriceAfterAi";
const AI_MODEL_KEY = "photo-demo:aiModel";

let seq = 0;
const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** 照片組成有變就清掉已辨識的商品資訊（需要重新辨識）。 */
function withPhotoIds(p: Product, photoIds: string[]): Product {
  if (
    photoIds.length === p.photoIds.length &&
    photoIds.every((id, i) => id === p.photoIds[i])
  ) {
    return p;
  }
  return {
    ...p,
    photoIds,
    info: undefined,
    infoStatus: "idle",
    infoError: undefined,
  };
}

/** 新的上架資料：帶入賣家預設的交易方式，和已辨識的品名／品牌／分類 */
function newListing(p: Product): Listing {
  return emptyListing({
    ...loadSellerDefaults(),
    ...(p.info
      ? { name: p.info.name, brand: p.info.brand, category: p.info.category }
      : {}),
  });
}

/** 還需要 AI 填資料的商品（沒辨識過，或舊版只有品名沒有上架欄位） */
const needsAi = (p: Product) =>
  p.infoStatus !== "running" && (p.infoStatus !== "done" || !p.listing);

export default function Home() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedPhotos, setSelectedPhotos] = useState<Set<string>>(new Set());
  const [checkedProducts, setCheckedProducts] = useState<Set<string>>(
    new Set()
  );
  const [autoGroup, setAutoGroup] = useState(false);
  /** AI 填完上架資料後順便查行情（預設關閉） */
  const [autoPrice, setAutoPrice] = useState(false);
  const [groupingIds, setGroupingIds] = useState<Set<string>>(new Set());
  const [groupProgress, setGroupProgress] = useState({ done: 0, total: 0 });
  const [groupError, setGroupError] = useState<string | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [photoErrors, setPhotoErrors] = useState<Record<string, string>>({});
  const [recognizing, setRecognizing] = useState(false);
  /** 選的 AI 模型；空字串 = 伺服器預設 */
  const [model, setModel] = useState("");
  const [modelInfo, setModelInfo] = useState<ModelsResponseBody | null>(null);
  /** 模型額度用完或停用：顯示提示，直接在上面換模型 */
  const [modelIssue, setModelIssue] = useState<{ text: string; canSwitch: boolean } | null>(null);
  const [priceBatch, setPriceBatch] = useState<PriceBatch | null>(null);
  const [zoomId, setZoomId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  /** 上方（手機在下方）的兩個分頁 */
  const [view, setView] = useState<"photos" | "products">("photos");

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  // 非同步工作（AI 分組 / 辨識）需要讀到最新狀態，用 ref 同步一份
  const photosRef = useRef<Photo[]>([]);
  const productsRef = useRef<Product[]>([]);
  const autoGroupRef = useRef(false);
  const autoPriceRef = useRef(false);
  const modelRef = useRef("");
  const stopPriceRef = useRef<AbortController | null>(null);
  const groupingIdsRef = useRef<Set<string>>(new Set());
  const groupChainRef = useRef<Promise<void>>(Promise.resolve());
  const compressCacheRef = useRef(new Map<string, Promise<CompressedImage>>());

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  useEffect(() => {
    const saved = window.localStorage.getItem(AUTO_GROUP_KEY) === "1";
    autoGroupRef.current = saved;
    setAutoGroup(saved);
    const price = window.localStorage.getItem(AUTO_PRICE_KEY) === "1";
    autoPriceRef.current = price;
    setAutoPrice(price);
    modelRef.current = window.localStorage.getItem(AI_MODEL_KEY) ?? "";
    setModel(modelRef.current);
  }, []);

  // ---------- AI 模型（分組、填資料、查價共用）----------

  const loadModels = useCallback(async () => {
    try {
      const res = await fetch("/api/models");
      if (res.ok) setModelInfo((await res.json()) as ModelsResponseBody);
    } catch {
      // 讀不到清單就繼續用預設模型
    }
  }, []);
  useEffect(() => {
    loadModels();
  }, [loadModels]);

  const changeModel = useCallback((id: string) => {
    modelRef.current = id;
    setModel(id);
    setModelIssue(null);
    window.localStorage.setItem(AI_MODEL_KEY, id);
  }, []);

  /** 所有 AI 呼叫都走這裡：帶上選的模型；額度用完或模型停用時跳出換模型的提示 */
  const askAi = useCallback(async <T,>(url: string, body: object, signal?: AbortSignal): Promise<T> => {
    const used = modelRef.current;
    try {
      return await postJsonWithRetry<T>(url, { ...body, model: used || undefined }, undefined, signal);
    } catch (e) {
      // 等待期間已經換了模型，就不用再提示
      if (isModelIssue(e) && modelRef.current === used) {
        const canSwitch = !isSearchQuota(e instanceof Error ? e.message : "");
        setModelIssue({ text: friendlyError(e, "ai"), canSwitch });
      }
      throw e;
    }
  }, []);

  const changeAutoPrice = useCallback((on: boolean) => {
    autoPriceRef.current = on;
    setAutoPrice(on);
    window.localStorage.setItem(AUTO_PRICE_KEY, on ? "1" : "0");
  }, []);

  // ---------- 自動保存（IndexedDB）----------

  const [restored, setRestored] = useState(false);

  // 還原上次的進度。還原完成前就匯入的照片排在還原內容之後。
  useEffect(() => {
    let cancelled = false;
    // 開啟同步時，還沒下載到這台的照片也要留在商品裡
    loadWorkspace({ keepMissing: syncKeyEnabled() }).then((ws) => {
      if (cancelled) return;
      if (ws.photos.length > 0) {
        photosRef.current = [...ws.photos, ...photosRef.current];
        setPhotos(photosRef.current);
        productsRef.current = [...ws.products, ...productsRef.current];
        setProducts(productsRef.current);
        setCheckedProducts((prev) => new Set([...ws.checkedProducts, ...prev]));
      }
      setRestored(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 清單、分組、辨識結果、勾選有變動就保存（稍微延遲，避免頻繁寫入）
  useEffect(() => {
    if (!restored) return;
    const t = setTimeout(() => {
      saveMeta({ photos, products, checkedProducts }).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [photos, products, checkedProducts, restored]);

  // ---------- 跨裝置同步 ----------

  const sync = useSync({
    restored,
    photos,
    products,
    photosRef,
    productsRef,
    setPhotos,
    setProducts,
  });

  const changeAutoGroup = useCallback((on: boolean) => {
    autoGroupRef.current = on;
    setAutoGroup(on);
    window.localStorage.setItem(AUTO_GROUP_KEY, on ? "1" : "0");
  }, []);

  // ---------- 衍生資料 ----------

  const photoById = useMemo(
    () => new Map(photos.map((p) => [p.id, p])),
    [photos]
  );
  const productOfPhoto = useMemo(() => {
    const m = new Map<string, string>();
    for (const prod of products) for (const id of prod.photoIds) m.set(id, prod.id);
    return m;
  }, [products]);
  const pool = useMemo(
    () => photos.filter((p) => !productOfPhoto.has(p.id)),
    [photos, productOfPhoto]
  );
  const poolByFolder = useMemo(() => {
    const m = new Map<string, Photo[]>();
    for (const p of pool) {
      if (!m.has(p.folder)) m.set(p.folder, []);
      m.get(p.folder)!.push(p);
    }
    return Array.from(m.entries());
  }, [pool]);
  const groupablePool = pool.filter((p) => !groupingIds.has(p.id));
  const grouping = groupingIds.size > 0;

  // ---------- 共用工具 ----------

  const getCompressed = useCallback(
    (photo: Photo, maxDimension: number, quality: number) => {
      const key = `${photo.id}@${maxDimension}`;
      const cache = compressCacheRef.current;
      let job = cache.get(key);
      if (!job) {
        job = compressImage(photo.file, { maxDimension, quality });
        job.catch(() => cache.delete(key));
        cache.set(key, job);
      }
      return job;
    },
    []
  );

  const isUngrouped = useCallback((id: string) => {
    if (!photosRef.current.some((p) => p.id === id)) return false;
    return !productsRef.current.some((prod) => prod.photoIds.includes(id));
  }, []);

  // ---------- 階段 2：AI 自動分組 ----------

  const finishGrouping = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    for (const id of ids) groupingIdsRef.current.delete(id);
    setGroupingIds(new Set(groupingIdsRef.current));
    setGroupProgress((p) => ({ ...p, done: p.done + ids.length }));
  }, []);

  const commitAiGroups = useCallback((groups: string[][]) => {
    const ids = groups.map(() => newId("prd"));
    setProducts((prev) => {
      const assigned = new Set(prev.flatMap((p) => p.photoIds));
      const present = new Set(photosRef.current.map((p) => p.id));
      const added: Product[] = [];
      groups.forEach((g, i) => {
        // 使用者可能在 AI 處理期間手動分組或刪除照片，以使用者為準
        const photoIds = g.filter((id) => present.has(id) && !assigned.has(id));
        if (photoIds.length === 0) return;
        photoIds.forEach((id) => assigned.add(id));
        added.push({
          id: ids[i],
          photoIds,
          source: "ai",
          infoStatus: "idle",
          createdAt: Date.now() + i,
        });
      });
      return added.length > 0 ? [...prev, ...added] : prev;
    });
  }, []);

  const runGroupingJob = useCallback(
    async (order: string[]) => {
      let idx = 0;
      let carry: string[] = [];

      while (idx < order.length || carry.length > 0) {
        const chunk: { id: string; img: CompressedImage; name: string }[] = [];
        let bytes = 0;

        // 上一批尾端那組（可能被批次邊界切開）放到這批開頭重新配對
        for (const id of carry) {
          const photo = photosRef.current.find((p) => p.id === id);
          if (!photo || !isUngrouped(id)) {
            finishGrouping([id]);
            continue;
          }
          const img = await getCompressed(photo, GROUP_DIM, GROUP_QUALITY);
          chunk.push({ id, img, name: photo.name });
          bytes += img.base64.length;
        }
        carry = [];

        while (idx < order.length && chunk.length < GROUP_MAX_PER_CALL) {
          const id = order[idx];
          const photo = photosRef.current.find((p) => p.id === id);
          if (!photo || !isUngrouped(id)) {
            idx++;
            finishGrouping([id]);
            continue;
          }
          let img: CompressedImage;
          try {
            img = await getCompressed(photo, GROUP_DIM, GROUP_QUALITY);
          } catch (e) {
            idx++;
            console.warn("[image]", e);
            setPhotoErrors((prev) => ({ ...prev, [id]: "讀不出來，請轉成 JPG 再匯入" }));
            finishGrouping([id]);
            continue;
          }
          if (chunk.length > 0 && bytes + img.base64.length > GROUP_BYTE_BUDGET) {
            break;
          }
          chunk.push({ id, img, name: photo.name });
          bytes += img.base64.length;
          idx++;
        }

        if (chunk.length === 0) continue;
        const hasMore = idx < order.length;

        try {
          const res = await askAi<GroupResponseBody>("/api/group", {
            images: chunk.map((c) => ({
              data: c.img.base64,
              mimeType: c.img.mimeType,
              name: c.name,
            })),
          });
          let groups = res.groups
            .map((g) => g.map((i) => chunk[i]?.id).filter((id): id is string => !!id))
            .filter((g) => g.length > 0);

          if (hasMore) {
            const lastId = chunk[chunk.length - 1].id;
            const tail = groups.find((g) => g.includes(lastId));
            if (tail && tail.length <= Math.floor(chunk.length / 2)) {
              carry = tail;
              groups = groups.filter((g) => g !== tail);
            }
          }

          commitAiGroups(groups);
          finishGrouping(groups.flat());
          // 模型漏掉的照片（理論上 server 已補齊）留在未分類
          const covered = new Set([...groups.flat(), ...carry]);
          finishGrouping(chunk.map((c) => c.id).filter((id) => !covered.has(id)));
        } catch (e) {
          setGroupError(friendlyError(e, "ai"));
          finishGrouping(chunk.map((c) => c.id));
          // 額度用完：後面的批次也不會成功，照片留在未分類，換模型後再按一次
          if (isModelIssue(e)) {
            finishGrouping(order.slice(idx));
            return;
          }
        }
      }
    },
    [askAi, commitAiGroups, finishGrouping, getCompressed, isUngrouped]
  );

  const enqueueGrouping = useCallback(
    (ids: string[]) => {
      const fresh = ids.filter((id) => !groupingIdsRef.current.has(id));
      if (fresh.length === 0) return;
      const wasIdle = groupingIdsRef.current.size === 0;
      fresh.forEach((id) => groupingIdsRef.current.add(id));
      setGroupingIds(new Set(groupingIdsRef.current));
      setGroupProgress((p) =>
        wasIdle
          ? { done: 0, total: fresh.length }
          : { ...p, total: p.total + fresh.length }
      );
      if (wasIdle) setGroupError(null);
      groupChainRef.current = groupChainRef.current
        .then(() => runGroupingJob(fresh))
        .catch((e) => setGroupError(friendlyError(e, "ai")));
    },
    [runGroupingJob]
  );

  const groupPool = useCallback(() => {
    enqueueGrouping(groupablePool.map((p) => p.id));
  }, [enqueueGrouping, groupablePool]);

  // ---------- 階段 0：匯入 ----------

  const addImported = useCallback(
    (files: ImportedFile[]) => {
      if (files.length === 0) {
        setImportNote("這裡沒有可匯入的圖片。請換一個資料夾，或直接選照片。");
        return;
      }
      const existing = new Set(photosRef.current.map((p) => p.key));
      const next: Photo[] = [];
      // 匯入時間：跨裝置同步後照片順序一致
      const importedAt = Date.now();
      let dup = 0;
      for (const f of sortImported(files)) {
        const key = fileKey(f);
        if (existing.has(key)) {
          dup++;
          continue;
        }
        existing.add(key);
        next.push({
          id: newId("img"),
          key,
          file: f.file,
          name: f.file.name,
          folder: f.folder,
          previewUrl: URL.createObjectURL(f.file),
          addedAt: importedAt + next.length,
        });
      }
      const folders = new Set(next.map((p) => p.folder).filter(Boolean)).size;
      setImportNote(
        `已匯入 ${next.length} 張` +
          (folders > 0 ? `（${folders} 個資料夾）` : "") +
          (dup > 0 ? `，略過重複 ${dup} 張` : "")
      );
      if (next.length === 0) return;

      photosRef.current = [...photosRef.current, ...next];
      setPhotos(photosRef.current);
      savePhotoFiles(next).catch(() => {});
      if (autoGroupRef.current) enqueueGrouping(next.map((p) => p.id));
    },
    [enqueueGrouping]
  );

  // 拖放：可一次拖入多個資料夾 + 檔案
  const addImportedRef = useRef(addImported);
  useEffect(() => {
    addImportedRef.current = addImported;
  }, [addImported]);

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const onOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      fromDataTransfer(e.dataTransfer)
        .then((files) => addImportedRef.current(files))
        .catch((err) => {
          console.warn("[import]", err);
          setImportNote("匯入沒有完成。請再拖放一次，或改用「選照片」。");
        });
    };
    document.addEventListener("dragenter", onEnter);
    document.addEventListener("dragover", onOver);
    document.addEventListener("dragleave", onLeave);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("dragenter", onEnter);
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("dragleave", onLeave);
      document.removeEventListener("drop", onDrop);
    };
  }, []);

  // ---------- 照片 / 商品操作 ----------

  const deletePhoto = useCallback((id: string) => {
    const target = photosRef.current.find((p) => p.id === id);
    if (target) URL.revokeObjectURL(target.previewUrl);
    deletePhotoFile(id).catch(() => {});
    photosRef.current = photosRef.current.filter((p) => p.id !== id);
    setPhotos(photosRef.current);
    setProducts((prev) =>
      prev
        .map((p) =>
          p.photoIds.includes(id)
            ? withPhotoIds(p, p.photoIds.filter((x) => x !== id))
            : p
        )
        .filter((p) => p.photoIds.length > 0)
    );
    setSelectedPhotos((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    for (const key of compressCacheRef.current.keys()) {
      if (key.startsWith(`${id}@`)) compressCacheRef.current.delete(key);
    }
  }, []);

  const clearAll = useCallback(() => {
    setConfirmingClear(false);
    photosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    photosRef.current = [];
    setPhotos([]);
    setProducts([]);
    setSelectedPhotos(new Set());
    setCheckedProducts(new Set());
    setPhotoErrors({});
    setImportNote(null);
    setGroupError(null);
    setPriceBatch(null);
    compressCacheRef.current.clear();
    clearWorkspace().catch(() => {});
  }, []);

  const togglePhoto = useCallback((id: string) => {
    setSelectedPhotos((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleFolder = useCallback(
    (folderPhotos: Photo[]) => {
      const ids = folderPhotos
        .map((p) => p.id)
        .filter((id) => !groupingIds.has(id));
      setSelectedPhotos((prev) => {
        const next = new Set(prev);
        const allOn = ids.every((id) => next.has(id));
        ids.forEach((id) => (allOn ? next.delete(id) : next.add(id)));
        return next;
      });
    },
    [groupingIds]
  );

  /** 把已勾選的照片移到指定商品；沒有指定就建立新商品（階段 1）。 */
  const moveSelected = useCallback(
    (targetProductId?: string) => {
      const ids = photos
        .map((p) => p.id)
        .filter((id) => selectedPhotos.has(id) && !groupingIds.has(id));
      if (ids.length === 0) return;
      const moving = new Set(ids);
      const createdId = newId("prd");

      setProducts((prev) => {
        const next: Product[] = [];
        for (const p of prev) {
          if (p.id === targetProductId) {
            const keep = p.photoIds.filter((id) => !moving.has(id));
            next.push(withPhotoIds(p, [...keep, ...ids]));
            continue;
          }
          const keep = p.photoIds.filter((id) => !moving.has(id));
          if (keep.length > 0) next.push(withPhotoIds(p, keep));
        }
        if (!targetProductId) {
          next.push({
            id: createdId,
            photoIds: ids,
            source: "manual",
            infoStatus: "idle",
            createdAt: Date.now(),
          });
        }
        return next;
      });
      setSelectedPhotos(new Set());
    },
    [photos, selectedPhotos, groupingIds]
  );

  const removeFromProduct = useCallback((productId: string, photoId: string) => {
    setProducts((prev) =>
      prev
        .map((p) =>
          p.id === productId
            ? withPhotoIds(p, p.photoIds.filter((id) => id !== photoId))
            : p
        )
        .filter((p) => p.photoIds.length > 0)
    );
  }, []);

  const dissolveProduct = useCallback((productId: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== productId));
    setCheckedProducts((prev) => {
      if (!prev.has(productId)) return prev;
      const next = new Set(prev);
      next.delete(productId);
      return next;
    });
  }, []);

  // ---------- 照片角色、上架資料 ----------

  const updatePhoto = useCallback(
    (id: string, patch: { role?: PhotoRole; note?: string }) => {
      photosRef.current = photosRef.current.map((p) =>
        p.id === id ? { ...p, ...patch, roleEdited: true } : p
      );
      setPhotos(photosRef.current);
    },
    []
  );

  /** 調整上架順序（不影響已填的資料） */
  const reorderPhotos = useCallback((productId: string, photoIds: string[]) => {
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id !== productId) return p;
        const same =
          photoIds.length === p.photoIds.length &&
          photoIds.every((id) => p.photoIds.includes(id));
        return same ? { ...p, photoIds } : p;
      })
    );
  }, []);

  const setListingField = useCallback(
    <K extends keyof Listing>(productId: string, key: K, value: Listing[K]) => {
      setProducts((prev) =>
        prev.map((p) => {
          if (p.id !== productId) return p;
          const edited = p.editedFields ?? [];
          return {
            ...p,
            listing: { ...(normalizeListing(p.listing) ?? newListing(p)), [key]: value },
            editedFields: edited.includes(key) ? edited : [...edited, key],
          };
        })
      );
    },
    []
  );

  const openEditor = useCallback((productId: string) => {
    setProducts((prev) =>
      prev.map((p) => (p.id === productId && !p.listing ? { ...p, listing: newListing(p) } : p))
    );
    setEditingId(productId);
    setView("products");
  }, []);

  // ---------- 階段 3：AI 填上架資料 ----------

  /**
   * AI 看一個商品的照片 → 填入上架欄位、標記每張照片。
   * overwrite=false 只填空白欄位；true 覆蓋 AI 填過的欄位。使用者改過的欄位與照片標記一律保留。
   */
  const recognizeOne = useCallback(
    async (pid: string, overwrite: boolean): Promise<"stop" | void> => {
      const prod = productsRef.current.find((p) => p.id === pid);
      if (!prod || prod.infoStatus === "running") return;
      // 只看有哪些照片，不看順序：處理期間調整排序不影響結果
      const photoSet = (p: Product) => [...p.photoIds].sort().join(",");
      const signature = photoSet(prod);
      const update = (fn: (p: Product) => Product) =>
        setProducts((prev) =>
          prev.map((p) =>
            // 處理期間照片組成被改過，就丟棄這次結果
            p.id === pid && photoSet(p) === signature ? fn(p) : p
          )
        );

      update((p) => ({ ...p, infoStatus: "running", infoError: undefined }));
      try {
        const sentIds: string[] = [];
        const images = [];
        for (const id of prod.photoIds.slice(0, RECOG_MAX_PHOTOS)) {
          const photo = photosRef.current.find((p) => p.id === id);
          if (!photo) continue;
          const img = await getCompressed(photo, RECOG_DIM, RECOG_QUALITY);
          images.push({ data: img.base64, mimeType: img.mimeType });
          sentIds.push(id);
        }
        const res = await askAi<RecognizeResponseBody>("/api/recognize", {
          images,
        });

        const labels = new Map(
          (res.photos ?? [])
            .filter((l) => sentIds[l.index])
            .map((l) => [sentIds[l.index], l])
        );
        if (labels.size > 0) {
          photosRef.current = photosRef.current.map((p) => {
            const l = labels.get(p.id);
            if (!l || p.roleEdited) return p;
            if (!overwrite && p.role) return p;
            return { ...p, role: l.role, note: l.note || (overwrite ? "" : p.note) };
          });
          setPhotos(photosRef.current);
        }
        const mergeInto = (p: Product) =>
          mergeAiListing(
            normalizeListing(p.listing) ?? newListing(p),
            res.listing ?? {},
            p.editedFields,
            overwrite
          );
        update((p) => ({ ...p, info: res.product, infoStatus: "done", listing: mergeInto(p) }));

        // 順便查行情：用剛填好的品牌型號（setState 是延後執行的，所以從目前的快照再算一次）
        // 處理期間照片組成被改過（結果被丟棄）就不查價
        const now = productsRef.current.find((p) => p.id === pid);
        if (autoPriceRef.current && now && photoSet(now) === signature) {
          await lookupPriceFor(pid, mergeInto(now));
        }
      } catch (e) {
        update((p) => ({ ...p, infoStatus: "error", infoError: friendlyError(e, "ai") }));
        if (isModelIssue(e)) return "stop";
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [askAi, getCompressed]
  );

  /**
   * 「填完順便查行情」和整批查價：用品牌型號查價，結果填入空白的參考價與查價筆記。
   * 回傳 stop：按了停止、額度用完或模型停用，其他商品先不查。
   */
  const lookupPriceFor = async (
    pid: string,
    listing: Listing,
    signal?: AbortSignal
  ): Promise<"ok" | "error" | "stop"> => {
    const query = searchQuery(listing).trim();
    if (!query) return "error";
    const setPrice = (fn: (p: Product) => Product) =>
      setProducts((prev) => prev.map((p) => (p.id === pid ? fn(p) : p)));
    setPrice((p) => ({ ...p, priceStatus: "running", priceError: undefined }));
    try {
      const r = await askAi<PriceResponseBody>("/api/price", {
        query,
        condition: listing.condition || undefined,
      }, signal);
      setPrice((p) => ({
        ...p,
        priceStatus: "done",
        listing: applyAutoPrice(
          normalizeListing(p.listing) ?? newListing(p),
          r,
          query,
          p.editedFields
        ),
      }));
      return "ok";
    } catch (e) {
      if (signal?.aborted) {
        setPrice((p) => ({ ...p, priceStatus: undefined }));
        return "stop";
      }
      setPrice((p) => ({ ...p, priceStatus: "error", priceError: friendlyError(e, "ai") }));
      return isModelIssue(e) ? "stop" : "error";
    }
  };

  const pendingInfo = products.filter(needsAi);

  const recognizeProducts = useCallback(async () => {
    if (recognizing) return;
    setRecognizing(true);
    const targets = productsRef.current.filter(needsAi).map((p) => p.id);
    for (const pid of targets) {
      const prod = productsRef.current.find((p) => p.id === pid);
      if (!prod || !needsAi(prod)) continue;
      // 額度用完：後面的也不會成功，先停下來等換模型
      if ((await recognizeOne(pid, false)) === "stop") break;
    }
    setRecognizing(false);
  }, [recognizing, recognizeOne]);

  // ---------- 整批查價 ----------

  /** 一件一件查；失敗的跳過，額度用完或按停止就留下還沒查的 */
  const runPriceBatch = async (ids: string[], before?: Pick<PriceBatch, "done" | "failed">) => {
    if (ids.length === 0 || pricing) return;
    const stopper = new AbortController();
    stopPriceRef.current = stopper;
    let done = before?.done ?? 0;
    const failed = [...(before?.failed ?? [])];
    const total = done + ids.length;
    const report = (phase: PriceBatch["phase"], rest: string[]) =>
      setPriceBatch({ phase, done, total, rest, failed: [...failed] });

    for (let i = 0; i < ids.length; i++) {
      if (stopper.signal.aborted) return report("paused", ids.slice(i));
      report("running", ids.slice(i));
      const p = productsRef.current.find((x) => x.id === ids[i]);
      const listing = normalizeListing(p?.listing);
      // 查到一半被拆散的商品直接略過
      if (p && listing) {
        const result = await lookupPriceFor(p.id, listing, stopper.signal);
        if (result === "stop") return report("paused", ids.slice(i));
        if (result === "error") failed.push(p.id);
      }
      done++;
    }
    report("done", []);
  };

  /** 立刻中斷正在查的那件；它會留在還沒查的清單裡，「接著查」時重查 */
  const stopPriceBatch = () => stopPriceRef.current?.abort();

  const pricing = priceBatch?.phase === "running";
  const unpriced = products.filter((p) => needsPrice(p.listing));

  /** 查到建議價、但還沒填售價的商品 */
  const suggestible = products.flatMap((p) => {
    const price = p.listing && !p.listing.price.trim() && latestAiPrice(p.listing.priceNote)?.suggested;
    return price ? [{ id: p.id, price: String(price) }] : [];
  });
  const applySuggested = () => suggestible.forEach((s) => setListingField(s.id, "price", s.price));

  const exportCsv = useCallback(() => {
    const rows = productsRef.current.map((p) => ({
      listing: normalizeListing(p.listing) ?? newListing(p),
      photos: p.photoIds
        .map((id) => photosRef.current.find((x) => x.id === id))
        .filter((x): x is Photo => !!x),
    }));
    const date = new Date().toISOString().slice(0, 10);
    downloadBlob(
      new Blob([listingsCsv(rows)], { type: "text/csv;charset=utf-8" }),
      `上架資料_${date}.csv`
    );
  }, []);

  // ---------- 複製清單 ----------

  const namedProducts = products.filter(productTitle);

  const toggleChecked = useCallback((id: string) => {
    setCheckedProducts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllChecked = () => {
    const allOn = namedProducts.every((p) => checkedProducts.has(p.id));
    setCheckedProducts(allOn ? new Set() : new Set(namedProducts.map((p) => p.id)));
  };

  const copyChecked = async () => {
    const text = namedProducts
      .filter((p) => checkedProducts.has(p.id))
      .map((p) => {
        const price = formatPrice(p.listing?.price ?? "");
        const title = p.listing?.title.trim();
        const brand = (p.listing?.brand || p.info?.brand || "").trim();
        const name = title || (brand ? `${productTitle(p)}（${brand}）` : productTitle(p));
        return price ? `${name} ${price}` : name;
      })
      .join("\n");
    if (!text) return false;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      window.prompt("無法自動複製，請手動複製以下內容：", text);
      return false;
    }
  };

  // ---------- 放大檢視 ----------

  const zoomPhoto = zoomId ? photoById.get(zoomId) : undefined;
  useEffect(() => {
    if (!zoomId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoomId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomId]);

  // ---------- 目前編輯的商品 ----------

  const opened = products.find((p) => p.id === editingId);
  /** 電腦版右邊一定有一件商品；手機版點了才打開 */
  const current = opened ?? products[0];
  const currentIndex = current ? products.indexOf(current) : -1;

  const changeView = (v: "photos" | "products") => {
    setView(v);
    setEditingId(null);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    if (view === "products") window.scrollTo(0, 0);
  }, [editingId, view]);

  const selectedCount = selectedPhotos.size;
  const anyRunning = products.some(
    (p) => p.infoStatus === "running" || p.priceStatus === "running"
  );
  const busy = grouping || recognizing || pricing || anyRunning;
  const photosView = view === "photos";
  const selecting = photosView && selectedCount > 0;
  /** 手機版打開某件商品時，頁首和分頁列讓位給商品自己的 */
  const mobileEditing = !photosView && !!opened;

  const navItem = (v: "photos" | "products", label: string) => (
    <button
      type="button"
      onClick={() => changeView(v)}
      aria-current={view === v ? "page" : undefined}
      className={`min-h-16 px-1 pt-[3px] border-b-3 ${
        view === v ? "border-ink font-semibold" : "border-transparent text-muted font-medium hover:text-ink"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="min-h-dvh">
      <header className={`bg-surface border-b border-line ${mobileEditing ? "hidden lg:block" : ""}`}>
        <div className="mx-auto max-w-[1440px] px-4 lg:px-8 flex items-center gap-3 lg:gap-8 min-h-14">
          <strong className="text-lg whitespace-nowrap">二手拍上架</strong>
          <nav aria-label="主要" className="hidden lg:flex gap-6">
            {navItem("photos", "照片")}
            {navItem("products", "商品")}
          </nav>
          <div className="ml-auto -mr-2 min-w-0 flex items-center gap-1 lg:gap-3">
            {(model || modelInfo) && <span className="hidden lg:inline text-sm text-muted whitespace-nowrap">AI 模型</span>}
            <ModelPicker
              models={modelInfo?.models ?? []}
              value={model || modelInfo?.defaultModel || ""}
              onChange={changeModel}
              className="flex-1 max-w-[210px]"
            />
            <SyncPanel
              enabled={sync.enabled}
              status={sync.status}
              onEnable={sync.enable}
              onDisable={sync.disable}
              onSyncNow={sync.syncNow}
            />
          </div>
        </div>
      </header>

      {/* ---------- 模型額度用完：在哪一頁都看得到，直接換 ---------- */}
      {modelIssue && (
        <div
          role="alert"
          className="fixed z-50 top-3 inset-x-3 mx-auto max-w-[460px] rounded-xl border border-flaw bg-surface p-4 shadow-xl text-[15px] flex flex-col gap-3"
        >
          <p>{modelIssue.text}</p>
          <div className="flex items-center gap-2">
            {!modelIssue.canSwitch ? (
              <a
                href="https://aistudio.google.com/rate-limit"
                target="_blank"
                rel="noreferrer"
                className={`${btnSecondary} flex-1`}
              >
                查看用量
              </a>
            ) : modelInfo ? (
              <ModelPicker
                models={modelInfo.models}
                value={model || modelInfo.defaultModel}
                onChange={changeModel}
                className="flex-1"
              />
            ) : (
              <button type="button" onClick={loadModels} className={`${btnSecondary} flex-1`}>
                讀取可用的模型
              </button>
            )}
            <button type="button" onClick={() => setModelIssue(null)} className={btnText}>
              關閉
            </button>
          </div>
        </div>
      )}

      {/* ---------- 照片：匯入、分組 ---------- */}
      {photosView && (
        <main
          className={`mx-auto px-4 lg:px-8 pt-5 lg:pt-8 pb-32 ${
            products.length > 0
              ? "max-w-[1440px] flex flex-col gap-10 md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-8 lg:gap-12 md:items-start"
              : "max-w-3xl"
          }`}
        >
          {/* 寬螢幕左欄固定在畫面上，往下捲商品時還看得到未分類照片，方便勾選後「移入已選」 */}
          <section
            className={`flex flex-col gap-4 ${
              products.length > 0 ? "md:sticky md:top-0 md:max-h-dvh md:overflow-y-auto md:py-4 md:-my-4 md:px-1 md:-mx-1" : ""
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-2xl lg:text-[26px] font-bold">
                {pool.length > 0 ? `未分類 ${pool.length} 張` : "照片"}
              </h1>
              <div className="grid grid-cols-3 gap-2 w-full sm:flex sm:w-auto">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className={`${photos.length === 0 ? btnPrimary : btnSecondary} !px-2 sm:!px-4 lg:hidden`}
                >
                  <CameraIcon /> 拍照
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`${btnSecondary} !px-2 sm:!px-4`}
                >
                  <ImageIcon /> 選照片
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className={`${btnSecondary} !px-2 sm:!px-4`}
                  title="連同子資料夾一起匯入，可重複加入多個資料夾"
                >
                  <FolderIcon /> 資料夾
                </button>
              </div>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  addImported(fromFileList(e.target.files));
                  e.target.value = "";
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  addImported(fromFileList(e.target.files));
                  e.target.value = "";
                }}
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                className="hidden"
                {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                onChange={(e) => {
                  addImported(fromFileList(e.target.files));
                  e.target.value = "";
                }}
              />
            </div>

            {pool.length > 0 && (
              <p className="text-[15px] text-muted text-balance">勾選同一件商品的照片來建立商品，或讓 AI 一次配對。</p>
            )}

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {pool.length > 0 && (
                <button
                  type="button"
                  onClick={groupPool}
                  disabled={groupablePool.length === 0}
                  className={btnPrimary}
                >
                  {grouping
                    ? `AI 分類中 ${groupProgress.done}/${groupProgress.total}` +
                      (groupablePool.length > 0 ? `，再加入 ${groupablePool.length} 張` : "")
                    : `AI 自動分類 ${groupablePool.length} 張`}
                </button>
              )}
              <label className={checkRow} title="每次匯入完，自動把同一件商品的照片配成一組">
                <input type="checkbox" checked={autoGroup} onChange={(e) => changeAutoGroup(e.target.checked)} />
                匯入後自動分類
              </label>
            </div>
            {groupError && <p className="text-sm text-flaw">AI 分類失敗：{groupError}</p>}

            {pool.length === 0 && restored && (
              <div className="rounded-xl border border-dashed border-edge px-6 py-12 text-center text-muted">
                {photos.length === 0 ? (
                  <>
                    <p className="font-semibold text-ink">先加入要賣的商品照片</p>
                    <p className="mt-1 text-[15px]">
                      <span className="hidden lg:inline">也可以把照片或資料夾直接拖進來。</span>
                      照片和資料會自動保存在這台裝置。
                    </p>
                  </>
                ) : (
                  <>
                    <p>照片都分好了。</p>
                    <button type="button" onClick={() => changeView("products")} className={`${btnSecondary} mt-3`}>
                      去填上架資料 <NextIcon />
                    </button>
                  </>
                )}
              </div>
            )}

            {poolByFolder.map(([folder, folderPhotos]) => {
              const selectable = folderPhotos.filter((p) => !groupingIds.has(p.id));
              const allOn = selectable.length > 0 && selectable.every((p) => selectedPhotos.has(p.id));
              return (
                <div key={folder || "__loose"}>
                  <div className="flex items-center justify-between gap-3 min-h-11 text-[15px]">
                    <h2 className="font-semibold truncate" title={folder || undefined}>
                      {folder || "個別加入"} <span className="font-normal text-muted">{folderPhotos.length} 張</span>
                    </h2>
                    {selectable.length > 0 && (
                      <button type="button" onClick={() => toggleFolder(folderPhotos)} className={`${btnText} !text-accent -mr-2`}>
                        {allOn ? "取消全選" : "全選"}
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 lg:gap-2.5">
                    {folderPhotos.map((photo) => (
                      <PhotoTile
                        key={photo.id}
                        photo={photo}
                        selected={selectedPhotos.has(photo.id)}
                        busy={groupingIds.has(photo.id)}
                        error={photoErrors[photo.id]}
                        onToggle={() => togglePhoto(photo.id)}
                        onRemove={() => deletePhoto(photo.id)}
                        removeLabel="刪除照片"
                        onZoom={() => setZoomId(photo.id)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}

            {(photos.length > 0 || importNote) && (
              <div className="flex items-center justify-between gap-3 text-sm text-muted">
                <p role="status">
                  {[photos.length > 0 && `共 ${photos.length} 張`, importNote].filter(Boolean).join("，")}
                </p>
                {photos.length > 0 && (
                  <button type="button" onClick={() => setConfirmingClear(true)} disabled={busy} className={`${btnText} -mr-2`}>
                    全部清除
                  </button>
                )}
              </div>
            )}
          </section>

          {products.length > 0 && (
            <section className="flex flex-col gap-4 min-w-0">
              <div className="flex items-center justify-between gap-3 min-h-11">
                <h2 className="text-2xl lg:text-[26px] font-bold">商品 {products.length} 件</h2>
                <button type="button" onClick={() => changeView("products")} className={btnSecondary}>
                  去填上架資料 <NextIcon />
                </button>
              </div>
              <div className="rounded-xl border border-line bg-surface">
                {products.map((product) => {
                  let movable = 0;
                  for (const id of selectedPhotos) {
                    if (!groupingIds.has(id) && productOfPhoto.get(id) !== product.id) movable++;
                  }
                  return (
                    <ProductCard
                      key={product.id}
                      product={product}
                      photos={product.photoIds.map((id) => photoById.get(id)).filter((p): p is Photo => !!p)}
                      selectedPhotos={selectedPhotos}
                      movableCount={movable}
                      photoErrors={photoErrors}
                      onMoveSelectedHere={() => moveSelected(product.id)}
                      onDissolve={() => dissolveProduct(product.id)}
                      onRemovePhoto={(photoId) => removeFromProduct(product.id, photoId)}
                      onTogglePhoto={togglePhoto}
                      onZoom={setZoomId}
                      onEdit={() => openEditor(product.id)}
                    />
                  );
                })}
              </div>
            </section>
          )}
        </main>
      )}

      {/* ---------- 商品：清單 + 上架資料 ---------- */}
      {!photosView &&
        (current ? (
          <main className="mx-auto max-w-[1440px] lg:px-8 lg:pt-8 lg:pb-14 lg:grid lg:grid-cols-[252px_minmax(0,1fr)] lg:gap-10 lg:items-start">
            <aside
              aria-label="商品清單"
              className={`px-4 pt-5 pb-28 lg:p-0 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto lg:px-2.5 lg:-mx-2.5 ${opened ? "hidden lg:block" : ""}`}
            >
              <ProductList
                products={products}
                photoById={photoById}
                currentId={current.id}
                onOpen={openEditor}
                pendingCount={pendingInfo.length}
                recognizing={recognizing}
                onRecognizeAll={recognizeProducts}
                autoPrice={autoPrice}
                onAutoPrice={changeAutoPrice}
                unpricedCount={unpriced.length}
                priceBatch={priceBatch}
                onPriceAll={() => runPriceBatch(unpriced.map((p) => p.id))}
                onPriceChecked={() =>
                  runPriceBatch(namedProducts.filter((p) => checkedProducts.has(p.id)).map((p) => p.id))
                }
                onPriceStop={stopPriceBatch}
                onPriceResume={() => priceBatch && runPriceBatch(priceBatch.rest, priceBatch)}
                onPriceRetry={() => priceBatch && runPriceBatch(priceBatch.failed)}
                onPriceDismiss={() => setPriceBatch(null)}
                suggestibleCount={suggestible.length}
                onApplySuggested={applySuggested}
                onExportCsv={exportCsv}
                checked={checkedProducts}
                onToggleChecked={toggleChecked}
                onToggleAll={toggleAllChecked}
                onCopyChecked={copyChecked}
              />
            </aside>
            <div className={`min-w-0 ${opened ? "" : "hidden lg:block"}`}>
              <ListingEditor
                product={current.listing ? current : { ...current, listing: newListing(current) }}
                index={currentIndex}
                photos={current.photoIds.map((id) => photoById.get(id)).filter((p): p is Photo => !!p)}
                onField={(key, value) => setListingField(current.id, key, value)}
                onPhoto={updatePhoto}
                onReorder={(ids) => reorderPhotos(current.id, ids)}
                onAiFill={(overwrite) => recognizeOne(current.id, overwrite)}
                askAi={askAi}
                onPrev={currentIndex > 0 ? () => openEditor(products[currentIndex - 1].id) : undefined}
                onNext={
                  currentIndex < products.length - 1 ? () => openEditor(products[currentIndex + 1].id) : undefined
                }
                onClose={() => setEditingId(null)}
                onZoom={setZoomId}
              />
            </div>
          </main>
        ) : (
          <main className="mx-auto max-w-3xl px-4 pt-8 pb-32">
            <div className="rounded-xl border border-dashed border-edge px-6 py-12 text-center">
              <p className="font-semibold">還沒有商品</p>
              <p className="mt-1 text-[15px] text-muted">先到「照片」把同一件商品的照片分成一組。</p>
              <button type="button" onClick={() => changeView("photos")} className={`${btnPrimary} mt-4`}>
                去分照片
              </button>
            </div>
          </main>
        ))}

      {/* ---------- 底部：已選照片，或手機的分頁列 ---------- */}
      {selecting && (
        <div className="fixed z-30 bottom-0 inset-x-0 lg:bottom-6 lg:px-4 pointer-events-none">
          <div className="pointer-events-auto mx-auto lg:max-w-[560px] lg:rounded-[14px] lg:shadow-xl bg-[#17191a] text-white dark:bg-[#2a2f32] flex items-center gap-2 pl-5 pr-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] lg:pb-2.5">
            <span className="flex-1 font-semibold" role="status">已選 {selectedCount} 張照片</span>
            <button type="button" onClick={() => setSelectedPhotos(new Set())} className={`${btnText} !text-white/80`}>
              取消
            </button>
            <button
              type="button"
              onClick={() => moveSelected()}
              className="min-h-11 px-4 rounded-lg bg-white text-[#17191a] text-[15px] font-semibold"
            >
              建立商品
            </button>
          </div>
        </div>
      )}
      {!selecting && !mobileEditing && (
        <nav
          aria-label="主要"
          className="lg:hidden fixed z-30 bottom-0 inset-x-0 flex bg-surface border-t border-line pb-[env(safe-area-inset-bottom)]"
        >
          {(
            [
              ["photos", "照片", GridIcon],
              ["products", "商品", ListIcon],
            ] as const
          ).map(([v, label, Icon]) => (
            <button
              key={v}
              type="button"
              onClick={() => changeView(v)}
              aria-current={view === v ? "page" : undefined}
              className={`flex-1 min-h-[60px] flex flex-col items-center justify-center gap-0.5 text-[13px] ${
                view === v ? "font-semibold" : "text-muted font-medium"
              }`}
            >
              <Icon size={22} />
              {label}
            </button>
          ))}
        </nav>
      )}

      {/* ---------- 拖放提示 ---------- */}
      {dragging && (
        <div className="fixed inset-0 z-50 bg-accent/15 border-4 border-dashed border-accent flex items-center justify-center pointer-events-none">
          <div className="rounded-lg bg-surface px-5 py-3 font-medium shadow">放開以匯入照片／資料夾</div>
        </div>
      )}

      {/* ---------- 全部清除確認 ---------- */}
      {confirmingClear && (
        <ConfirmDialog
          title={
            products.length > 0
              ? `清除全部 ${photos.length} 張照片和 ${products.length} 件商品？`
              : `清除全部 ${photos.length} 張照片？`
          }
          confirmLabel="全部清除"
          cancelLabel="先不要"
          danger
          onConfirm={clearAll}
          onCancel={() => setConfirmingClear(false)}
        >
          <p>{products.length > 0 ? "已填的上架資料也會一起刪除，無法復原。" : "刪除後無法復原。"}</p>
          {syncKeyEnabled() && (
            <p>跨裝置同步已開啟，雲端和其他裝置上的資料也會刪除。只想清這台裝置，請先關閉同步。</p>
          )}
        </ConfirmDialog>
      )}

      {/* ---------- 放大檢視 ---------- */}
      {zoomPhoto && (
        <div
          role="dialog"
          aria-modal
          aria-label="放大檢視"
          className="fixed inset-0 z-[60] bg-black/85 flex flex-col items-center justify-center p-4"
          onClick={() => setZoomId(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoomPhoto.previewUrl} alt={zoomPhoto.name} className="max-w-full max-h-[80vh] object-contain" />
          <p className="mt-3 text-sm text-white/80 text-center break-all">
            {zoomPhoto.folder ? `${zoomPhoto.folder}/` : ""}
            {zoomPhoto.name}
          </p>
          <button type="button" autoFocus className="mt-2 min-h-11 px-4 rounded-lg text-white border border-white/40">
            關閉
          </button>
        </div>
      )}
    </div>
  );
}
