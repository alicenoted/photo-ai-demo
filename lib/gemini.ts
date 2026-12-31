// Gemini 的共用設定（只在伺服器用）：金鑰、要用哪個模型、有哪些模型可以選。

import { GoogleGenAI } from "@google/genai";
import type { AiModel } from "@/lib/types";

/** 沒有指定模型時用這個（LINE Bot 沒有選單，一律用它）；可用環境變數 GEMINI_MODEL 更換 */
export const DEFAULT_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

export class MissingApiKeyError extends Error {}
export class EmptyModelResponseError extends Error {}

function apiKey(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new MissingApiKeyError("GEMINI_API_KEY is not configured on the server");
  return key;
}

export const geminiClient = () => new GoogleGenAI({ apiKey: apiKey() });

/** 網頁傳來的模型名稱：不是 Gemini 的名稱格式就用預設 */
export function resolveModel(model: unknown): string {
  return typeof model === "string" && /^gemini-[a-z0-9.-]{1,60}$/.test(model) ? model : DEFAULT_MODEL;
}

/** 調低隨機性。Gemini 3 之後官方建議維持預設值，調低反而可能重複輸出，所以只用在 2.x */
export const lowTemperature = (model: string, temperature: number) =>
  /^gemini-[12]\b/.test(model) ? { temperature } : {};

/** 看照片、回文字的一般模型；排除語音、畫圖、即時對話等特殊用途和固定版號的重複項目 */
const USABLE = /^gemini-(\d+(?:\.\d+)?)-(flash-lite|flash|pro)(-preview)?$/;
const TIER_ORDER = ["flash", "flash-lite", "pro"];
const TIER_LABEL: Record<string, string> = { flash: "Flash", "flash-lite": "Flash-Lite", pro: "Pro" };

/** 這把金鑰目前看得到的模型：新的在前面 */
export async function listModels(): Promise<AiModel[]> {
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", {
    headers: { "x-goog-api-key": apiKey() },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`got status: ${res.status}`);
  const body = (await res.json()) as {
    models?: { name?: string; supportedGenerationMethods?: string[] }[];
  };
  return (body.models ?? [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => (m.name ?? "").replace(/^models\//, ""))
    .flatMap((id) => {
      const m = id.match(USABLE);
      return m ? [{ id, version: Number(m[1]), tier: m[2], preview: !!m[3] }] : [];
    })
    .sort(
      (a, b) =>
        b.version - a.version ||
        TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) ||
        Number(a.preview) - Number(b.preview)
    )
    .map((m) => ({
      id: m.id,
      // 頁首很窄，不寫 Gemini 才分得出 Flash 和 Flash-Lite
      label: `${m.id.split("-")[1]} ${TIER_LABEL[m.tier]}${m.preview ? "（預覽版）" : ""}`,
    }));
}
