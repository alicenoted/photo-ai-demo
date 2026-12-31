/** 換個模型就可能解決的錯誤：額度用完、流量上限，或模型已停用 */
export function isModelIssue(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error);
  return /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(raw) || isModelGone(raw);
}

export const isModelGone = (raw: string) =>
  /models\/\S+ is not found|model\S* .*no longer available/i.test(raw);

/**
 * 查價被拒絕是因為 Google 搜尋的額度，不是模型的：同一把金鑰每個模型都會被拒絕，換模型沒用。
 * （Google 只回 429，沒說是哪一種額度；看照片填資料同時是正常的。）
 */
export const isSearchQuota = (raw: string) =>
  /^Price lookup failed:/.test(raw) && /\b429\b|RESOURCE_EXHAUSTED/.test(raw);

/** 每日額度用完，或這個模型沒有免費額度（limit: 0）：等幾秒重試也沒用 */
const isDailyLimit = (raw: string) => /PerDay|limit: 0\b/i.test(raw);

/**
 * POST JSON，遇到 429（免費額度限流）或 5xx 時指數退避重試。
 */
export async function postJsonWithRetry<T>(
  url: string,
  body: unknown,
  maxAttempts = 4,
  /** 使用者按停止：中斷請求，也不再等著重試 */
  signal?: AbortSignal
): Promise<T> {
  let lastError = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });

    if (res.ok) return (await res.json()) as T;

    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    lastError = errBody.error ?? `HTTP ${res.status}`;

    if (isModelGone(lastError) || isDailyLimit(lastError)) break;
    const isRateLimit = res.status === 429 || /\b429\b/.test(lastError);
    const isServerErr = res.status >= 500 || /\b5\d\d\b/.test(lastError);
    if ((!isRateLimit && !isServerErr) || attempt === maxAttempts) break;
    // 搜尋額度：只重試一次（可能只是一分鐘內查太多），還是不行就別再等
    if (isSearchQuota(lastError) && attempt >= 2) break;

    const baseMs = isRateLimit ? 7000 : 1500;
    const backoffMs = baseMs * 2 ** (attempt - 1) + Math.random() * 1000;
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, backoffMs);
      signal?.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
    });
    signal?.throwIfAborted();
  }
  throw new Error(lastError || "Unknown error");
}
