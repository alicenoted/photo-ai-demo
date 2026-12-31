"use client";

import type { AiModel } from "@/lib/types";

/** 選 AI 模型：頁首固定有一個，額度用完的提示裡也有一個 */
export function ModelPicker({
  models,
  value,
  onChange,
  className = "",
}: {
  models: AiModel[];
  /** 目前用的模型 */
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  if (!value) return null;
  const known = models.some((m) => m.id === value);
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label="AI 模型"
      title="AI 分類、填資料、查價都用這個模型"
      className={`min-h-11 min-w-0 rounded-lg border border-edge bg-surface text-ink px-2 text-base lg:text-sm ${className}`}
    >
      {!known && (
        <option value={value}>
          {value.replace(/^gemini-/, "")}
          {models.length > 0 ? "（可能已停用）" : ""}
        </option>
      )}
      {models.map((m) => (
        <option key={m.id} value={m.id}>
          {m.label}
        </option>
      ))}
    </select>
  );
}
