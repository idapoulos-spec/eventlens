// The real run's data checks (docs/prereg/signal-track-record.md §2, as amended on 2026-12-01 in
// docs/prereg/signal-track-record-results.md before any statistic): any problem stops the run
// before any statistic. Pure; problems and gaps name a symbol, a date, and a time, never a price.

import { newYorkClock } from "@/lib/analytics/track-record";
import { DISPLAY_TIME_ZONE } from "@/lib/format";
import { adjustIntradayForSplits } from "@/lib/market-data/session";
import type { StockBar } from "@/lib/market-data/types";
import type { Bars } from "./replay";

const HALF_HOUR_MS = 30 * 60 * 1000;
const HOUR_MS = 2 * HALF_HOUR_MS;
/** A session's first 30-minute bar closes at 10:00 New York; its last at 16:00, or 13:00 on an early close. */
const FIRST_CLOSE = 10 * HOUR_MS;
export const FULL_CLOSE = 16 * HOUR_MS;
export const EARLY_CLOSE = 13 * HOUR_MS;
/** Any bar-to-bar move larger than this, after the split adjustment, stops the run. */
export const MAX_MOVE = 0.4;

/**
 * NYSE's 1:00 PM early closes from 2023-01-23 to 2026-11-07, the bars' span. SPY's data must agree:
 * no bar closing 14:00–15:30 on these days.
 */
export const EARLY_CLOSES = ["2023-07-03", "2023-11-24", "2024-07-03", "2024-11-29", "2024-12-24", "2025-07-03", "2025-11-28", "2025-12-24"];

export type ProblemKind = "missing_daily" | "jump" | "calendar" | "fetches_disagree";

export interface BarProblem {
  symbol: string;
  kind: ProblemKind;
  /** The New York trading date (YYYY-MM-DD). */
  date: string;
}

/** A half-hour close a full session should have and the bars don't. */
export interface BarGap {
  symbol: string;
  date: string;
  /** New York clock time of the missing close, "HH:MM". */
  time: string;
}

export interface BarCheck {
  problems: BarProblem[];
  gaps: BarGap[];
}

const NY_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: DISPLAY_TIME_ZONE });
export const newYorkDate = (t: number) => NY_DATE.format(t);
/** A daily bar's trading date: it's stamped at 00:00 UTC of that date. */
const dailyDate = (b: StockBar) => new Date(b.t).toISOString().slice(0, 10);
const hhmm = (clock: number) => `${String(Math.floor(clock / HOUR_MS)).padStart(2, "0")}:${String((clock % HOUR_MS) / 60_000).padStart(2, "0")}`;

/** Each New York date's 30-minute bar close times, as clock times (ms since midnight). */
function clocksByDate(bars: readonly StockBar[]): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const b of bars) {
    const d = newYorkDate(b.t);
    const set = out.get(d) ?? new Set<number>();
    set.add(newYorkClock(b.t));
    out.set(d, set);
  }
  return out;
}

/** The close times a session has: every half hour from 10:00 to `last`. */
const expected = (last: number) => Array.from({ length: (last - FIRST_CLOSE) / HALF_HOUR_MS + 1 }, (_, i) => FIRST_CLOSE + i * HALF_HOUR_MS);

/**
 * Problems and gaps in the bars over the span's sessions (SPY's daily bars dated in [from, to]).
 * A session runs 10:00 to 16:00, or to 13:00 on an EARLY_CLOSES day; bars after 13:00 on those
 * days are left as they are (the page shows them) and checked no further.
 * - Problems stop the run: a symbol lacks the session's daily bar; SPY has a bar closing 14:00–15:30
 *   on an early close (the calendar disagrees with the data); after the page's split adjustment, a
 *   bar-to-bar move exceeds MAX_MOVE.
 * - Gaps are half-hour closes a session should have and doesn't: they pass only if a second fetch
 *   finds exactly the same ones (confirmGaps).
 */
export function checkBars(benchmark: string, bars: Record<string, Bars>, from: string, to: string): BarCheck {
  const problems: BarProblem[] = [];
  const gaps: BarGap[] = [];
  const sessions = bars[benchmark].daily.map(dailyDate).filter((d) => d >= from && d <= to);
  const early = new Set(EARLY_CLOSES);
  const benchClocks = clocksByDate(bars[benchmark].halfHourly);
  for (const date of sessions) {
    if (!early.has(date)) continue;
    const clocks = benchClocks.get(date) ?? new Set<number>();
    if ([...clocks].some((c) => c > EARLY_CLOSE + HALF_HOUR_MS && c < FULL_CLOSE)) problems.push({ symbol: benchmark, kind: "calendar", date });
  }
  for (const [symbol, b] of Object.entries(bars)) {
    const daily = new Set(b.daily.map(dailyDate));
    const clocks = clocksByDate(b.halfHourly);
    for (const date of sessions) {
      if (!daily.has(date)) problems.push({ symbol, kind: "missing_daily", date });
      const have = clocks.get(date) ?? new Set<number>();
      for (const c of expected(early.has(date) ? EARLY_CLOSE : FULL_CLOSE)) if (!have.has(c)) gaps.push({ symbol, date, time: hhmm(c) });
    }
    const adjusted = adjustIntradayForSplits(b.halfHourly, b.daily);
    for (let i = 1; i < adjusted.length; i++) {
      const date = newYorkDate(adjusted[i].t);
      if (date < from || date > to) continue;
      if (Math.abs(adjusted[i].close / adjusted[i - 1].close - 1) > MAX_MOVE) problems.push({ symbol, kind: "jump", date });
    }
  }
  return { problems, gaps };
}

const gapKey = (g: BarGap) => `${g.symbol} ${g.date} ${g.time}`;

/**
 * The first fetch's gaps, confirmed by a second fetch of the symbols that had any: a gap passes
 * only if the second fetch lacks the same close too, and the second fetch may not lack any other.
 * Anything else means a fetch came back incomplete, which stops the run.
 */
export function confirmGaps(first: readonly BarGap[], second: readonly BarGap[]): BarProblem[] {
  const a = new Set(first.map(gapKey));
  const b = new Set(second.map(gapKey));
  const differ = [...first.filter((g) => !b.has(gapKey(g))), ...second.filter((g) => !a.has(gapKey(g)))];
  return [...new Map(differ.map((g) => [`${g.symbol} ${g.date}`, { symbol: g.symbol, kind: "fetches_disagree" as const, date: g.date }])).values()];
}

/** Bars inside the official session, for entry and exit prices: on an early close, nothing after 13:00. */
export function officialSession(bars: readonly StockBar[]): StockBar[] {
  const early = new Set(EARLY_CLOSES);
  return bars.filter((b) => !(early.has(newYorkDate(b.t)) && newYorkClock(b.t) > EARLY_CLOSE));
}
