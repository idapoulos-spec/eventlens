import { formatProbability } from "@/lib/format";

/** The chance of each number a ladder event could report, lowest first: one bar each, its value at the tip. */
export function ReportedChances({ chances }: { chances: { label: string; p: number }[] }) {
  const max = Math.max(...chances.map((c) => c.p), 0.01);
  return (
    <ul className="grid gap-1.5 text-xs">
      {chances.map((c) => (
        <li key={c.label} className="grid grid-cols-[5.5rem_1fr] items-center gap-3">
          <span className="text-right text-ink-secondary">{c.label}</span>
          <span className="flex items-center gap-2">
            {/* Scaled to the tallest bar's chance, with room left for the value at its tip. */}
            <span aria-hidden className="h-3.5 rounded-r bg-series-kalshi" style={{ width: `${((c.p / max) * 80).toFixed(1)}%`, minWidth: c.p > 0 ? 2 : 0 }} />
            <span className="tabular-nums text-ink">{formatProbability(c.p, 1)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
