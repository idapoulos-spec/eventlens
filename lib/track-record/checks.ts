// The real run's data checks (docs/prereg/signal-track-record.md §2): any problem stops the run
// before any statistic. Pure; problems name a symbol, a kind, and a date, never a price.

import { newYorkClock } from "@/lib/analytics/track-record";
import { DISPLAY_TIME_ZONE } from "@/lib/format";
import { adjustIntradayForSplits } from "@/lib/market-data/session";
import type { StockBar } from "@/lib/market-data/types";
import type { Bars } from "./replay";

const HALF_HOUR_MS = 30 * 60 * 1000;
const HOUR_MS = 2 * HALF_HOUR_MS;
/** A session's first 30-minute bar closes at 10:00 New York; its last at 16:00, or 13:00 on an early close. */
const FIRST_CLOSE = 10 * HOUR_MS;
const LAST_CLOSES = [16 * HOUR_MS, 13 * HOUR_MS];
/** Any bar-to-bar move larger than this, after the split adjustment, stops the run. */
export const MAX_MOVE = 0.4;

export type ProblemKind = "missing_daily" | "missing_bars" | "benchmark_session" | "jump";

export interface BarProblem {
  symbol: string;
  kind: ProblemKind;
  /** The New York trading date (YYYY-MM-DD). */
  date: string;
}

const NY_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: DISPLAY_TIME_ZONE });
export const newYorkDate = (t: number) => NY_DATE.format(t);
/** A daily bar's trading date: it's stamped at 00:00 UTC of that date. */
const dailyDate = (b: StockBar) => new Date(b.t).toISOString().slice(0, 10);

/** Each New York date's 30-minute bar close times, as clock times (ms since midnight). */
function clocksByDate(bars: readonly StockBar[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const b of bars) {
    const d = newYorkDate(b.t);
    const list = out.get(d) ?? [];
    list.push(newYorkClock(b.t));
    out.set(d, list);
  }
  return out;
}

/** The close times a full session has: every half hour from 10:00 to `last`. */
const expected = (last: number) => Array.from({ length: (last - FIRST_CLOSE) / HALF_HOUR_MS + 1 }, (_, i) => FIRST_CLOSE + i * HALF_HOUR_MS);

/**
 * Every problem in the bars over the span's sessions (SPY's daily bars dated in [from, to]):
 * - the benchmark's own session doesn't run 10:00 to 16:00 (or to 13:00, an early close) with every half hour;
 * - a symbol lacks that session's daily bar, or any of the benchmark's half-hour closes that session;
 * - after the page's split adjustment, a bar-to-bar move exceeds MAX_MOVE.
 */
export function checkBars(benchmark: string, bars: Record<string, Bars>, from: string, to: string): BarProblem[] {
  const problems: BarProblem[] = [];
  const sessions = bars[benchmark].daily.map(dailyDate).filter((d) => d >= from && d <= to);
  const benchClocks = clocksByDate(bars[benchmark].halfHourly);
  const lastOf = new Map<string, number>();
  for (const date of sessions) {
    const clocks = benchClocks.get(date) ?? [];
    const last = Math.max(...clocks);
    const full = LAST_CLOSES.includes(last) && expected(last).every((c) => clocks.includes(c));
    if (!full) problems.push({ symbol: benchmark, kind: "benchmark_session", date });
    else lastOf.set(date, last);
  }
  for (const [symbol, b] of Object.entries(bars)) {
    const daily = new Set(b.daily.map(dailyDate));
    const clocks = clocksByDate(b.halfHourly);
    for (const date of sessions) {
      if (!daily.has(date)) problems.push({ symbol, kind: "missing_daily", date });
      const last = lastOf.get(date);
      if (last === undefined) continue;
      const have = clocks.get(date) ?? [];
      if (!expected(last).every((c) => have.includes(c))) problems.push({ symbol, kind: "missing_bars", date });
    }
    const adjusted = adjustIntradayForSplits(b.halfHourly, b.daily);
    for (let i = 1; i < adjusted.length; i++) {
      const date = newYorkDate(adjusted[i].t);
      if (date < from || date > to) continue;
      if (Math.abs(adjusted[i].close / adjusted[i - 1].close - 1) > MAX_MOVE) problems.push({ symbol, kind: "jump", date });
    }
  }
  return problems;
}
