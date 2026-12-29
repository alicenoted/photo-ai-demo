// 共用的 class：按鈕、輸入框、卡片。改樣式改這裡。

const btn =
  "inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-lg text-[15px] whitespace-nowrap disabled:opacity-45";

/** 畫面上最重要的動作 */
export const btnPrimary = `${btn} bg-ink text-on-ink font-semibold hover:opacity-90`;
export const btnSecondary = `${btn} border border-edge bg-surface text-ink font-medium hover:border-muted`;
export const btnText =
  "inline-flex items-center justify-center gap-1.5 min-h-11 px-2 text-sm text-muted whitespace-nowrap hover:text-ink disabled:opacity-45";
/** 手機 16px：避免 iOS 點輸入框時自動放大 */
export const inputCls =
  "w-full min-w-0 min-h-11 rounded-lg border border-edge bg-surface text-ink px-3 py-2 text-base lg:text-[15px] placeholder:text-muted/70";
export const cardCls = "rounded-xl border border-line bg-surface p-4 sm:p-5";
export const checkRow = "inline-flex items-center gap-2 min-h-11 text-[15px]";
