import { formatPrice, priceStats } from "@/lib/listing";

const money = (n: number) => formatPrice(String(Math.round(n)));

/** 查到的二手價排在一條線上；空心點是去掉不算的最貴一筆，藍線是建議價 */
export function PricePlot({ prices }: { prices: number[] }) {
  const stats = priceStats(prices);
  if (!stats) return null;
  const sorted = [...prices].sort((a, b) => a - b);
  const lo = stats.min;
  const hi = Math.max(stats.max, stats.suggested);
  const x = (n: number) => (hi === lo ? 50 : ((n - lo) / (hi - lo)) * 100);
  const sug = x(stats.suggested);
  return (
    <div>
      <div
        role="img"
        aria-label={`查到 ${stats.count} 筆二手價，${money(lo)} 到 ${money(stats.max)}，建議 ${money(stats.suggested)}`}
        className="relative h-[74px] mx-2"
      >
        <span
          className="absolute top-0 text-sm font-semibold text-accent whitespace-nowrap"
          // 靠近兩端時文字往內縮，不超出卡片
          style={{ left: `${sug}%`, transform: `translateX(-${Math.min(100, Math.max(0, sug < 15 ? 0 : sug > 85 ? 100 : 50))}%)` }}
        >
          建議 {money(stats.suggested)}
        </span>
        <span className="absolute inset-x-0 top-9 h-0.5 bg-edge" />
        {sorted.map((p, i) => {
          const dropped = sorted.length >= 3 && i === sorted.length - 1;
          return (
            <span
              key={i}
              className={`absolute top-[30px] w-3.5 h-3.5 -ml-[7px] rounded-full border-2 ${
                dropped ? "bg-surface border-muted" : "bg-ink border-ink"
              }`}
              style={{ left: `${x(p)}%` }}
            />
          );
        })}
        <span className="absolute top-6 w-[3px] h-[26px] -ml-[1.5px] bg-accent" style={{ left: `${sug}%` }} />
        <span className="absolute -left-2 bottom-0 text-[13px] text-muted tabular-nums">{money(lo)}</span>
        {hi !== lo && <span className="absolute -right-2 bottom-0 text-[13px] text-muted tabular-nums">{money(hi)}</span>}
      </div>
      <p className="mt-2.5 text-[13px] text-muted">
        {stats.count} 筆{stats.count >= 3 ? "去掉最貴" : ""}，中間價 {money(stats.median)}，再加 10%
      </p>
    </div>
  );
}
