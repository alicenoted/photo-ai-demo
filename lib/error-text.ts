/**
 * 把程式丟出的原始錯誤（多半是英文）換成給使用者看的說明：發生什麼事＋接下來怎麼做。
 * 原始內容印到 console，方便查問題。
 */

import { isModelGone, isSearchQuota } from "@/lib/api";

export type ErrorContext = "ai" | "sync" | "image";

const NETWORK = /failed to fetch|load failed|networkerror|network request failed/i;
const IMAGE = /could not be decoded|decode|InvalidStateError|canvas|toBlob|NotReadableError/i;
const TIMEOUT = /\b504\b|timeout|timed out|deadline/i;
const SERVER = /\b50[0-3]\b|overloaded|unavailable/i;

const AI_RULES: [RegExp, string][] = [
  [/GEMINI_API_KEY is not configured/i, "AI 功能還沒設定。請到 Vercel 加入 GEMINI_API_KEY，再重新部署。"],
  [/API key not valid|API_KEY_INVALID|API key expired|PERMISSION_DENIED/i, "AI 金鑰無法使用。請到 Vercel 檢查 GEMINI_API_KEY，更新後重新部署。"],
  [/\b429\b|RESOURCE_EXHAUSTED|quota/i, "這個 AI 模型的使用量已達上限。請換一個模型，或過幾分鐘再試。"],
  [/\b413\b|too large/i, "這批照片太大，傳不出去。請減少照片張數再試。"],
  [TIMEOUT, "AI 太久沒有回應。請再試一次，或減少照片張數。"],
  [/Empty response from model|JSON/i, "AI 這次沒有回傳完整結果。請再試一次。"],
  [IMAGE, "有照片讀不出來。請把照片轉成 JPG 後重新匯入。"],
  [SERVER, "AI 服務目前忙線。請過幾分鐘再試。"],
];

const SYNC_RULES: [RegExp, string][] = [
  [/\b413\b|too large/i, "有照片太大，無法上傳到雲端。請縮小照片後重新匯入。"],
  [IMAGE, "有照片讀不出來，無法上傳到雲端。請把照片轉成 JPG 後重新匯入。"],
];

const FALLBACK: Record<ErrorContext, string> = {
  ai: "AI 處理時出了問題。請再試一次。",
  sync: "同步沒有完成，這台裝置的資料都還在。請稍後按「立即同步」再試。",
  image: "圖片處理時出了問題。請重新整理頁面再試一次。",
};

/** fallback：認不出原因時的說明，預設依 context */
export function friendlyError(
  error: unknown,
  context: ErrorContext,
  fallback = FALLBACK[context]
): string {
  const raw = error instanceof Error ? error.message || error.name : String(error);
  console.warn(`[${context}]`, error);

  if (NETWORK.test(raw)) return "連不上伺服器。請檢查網路後再試一次。";
  const rules = context === "ai" ? AI_RULES : context === "sync" ? SYNC_RULES : [];
  if (context === "ai" && isSearchQuota(raw)) {
    return "上網查價的 Google 搜尋額度用完了，或這把金鑰沒有開放。換模型沒有用，請到 Google AI Studio 查看用量或開啟付費；也可以先用各平台的搜尋按鈕查價。";
  }
  if (context === "ai" && isModelGone(raw)) return "這個 AI 模型已經不能用了。請換一個模型再試。";
  for (const [pattern, text] of rules) if (pattern.test(raw)) return text;

  // 本來就寫給使用者看的中文訊息照原樣顯示；中文後面接英文原文或狀態碼的不算
  if (/[\u4e00-\u9fff]/.test(raw) && !/^同步失敗：|HTTP \d/.test(raw)) return raw;
  return fallback;
}
