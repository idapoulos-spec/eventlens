// The track record's data side: the front meeting's rows against a stock, from the store's
// candles and Twelve Data's bars held in memory, built with the page's own functions so each
// decision sees exactly what the page would have shown at that moment. Pure: the run script reads
// the store and fetches the bars; tests build the same inputs from the fake world. Nothing here
// keeps or prints a price.

import { buildExpectedRows, type ResearchRow } from "@/lib/analytics/research";
import { priceSeries, TRACK_RECORD, type PriceSeries, type ReplayPeriod, type ReplaySegment } from "@/lib/analytics/track-record";
import type { TimePoint } from "@/lib/analytics/types";
import { expectedAt, hourlyMarks, Outcome } from "@/lib/expected/engine";
import { storedOutcome } from "@/lib/expected/history";
import { mapEvent } from "@/lib/expected/mapping";
import type { StoredHistory, StoredOutcome } from "@/lib/expected/store";
import { researchStockPoints } from "@/lib/history/window";
import { benchmarkPoints } from "@/lib/market-data/benchmark-series";
import { adjustIntradayForSplits } from "@/lib/market-data/session";
import type { StockBar } from "@/lib/market-data/types";
import { officialSession } from "./checks";
import type { MeetingPeriod } from "./periods";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Every bar counts as fetched long after it closed; each decision cuts them at its own as-of time (panelInputAt). */
const SETTLED = Number.MAX_SAFE_INTEGER;

/** A stored Fed decision event: its outcome markets and their hourly history. */
export interface EventData {
  ticker: string;
  outcomes: StoredOutcome[];
  /** Covering at least the period and the 90 days (plus the engine's 7-day lookback) before it. */
  history: StoredHistory;
}

/** A symbol's bars as Twelve Data returns them: 30-minute (unadjusted for splits) and daily (adjusted). */
export interface Bars {
  halfHourly: StockBar[];
  daily: StockBar[];
}

/** A stock's observations as the page reads them, and its 30-minute closes for outcomes, both on the daily bars' split-adjusted basis. */
export interface StockSide {
  hourly: TimePoint[];
  series: PriceSeries;
}

/** How outcome bars are chosen: every bar, or (the real run, amended 2026-12-01) only those inside the official session. */
export interface SideOptions {
  officialOutcomes?: boolean;
}

const outcomeSeries = (adjusted: StockBar[], { officialOutcomes = false }: SideOptions) =>
  priceSeries((officialOutcomes ? officialSession(adjusted) : adjusted).map((b) => ({ t: b.t, value: b.close })));

/**
 * The page's stock points (researchStockPoints) and outcome bars, from bars split-adjusted as the
 * page adjusts them. The signal's inputs keep every bar, as the page shows them; with
 * `officialOutcomes`, entry and exit prices skip bars after 13:00 on an early close.
 */
export function stockSide({ halfHourly, daily }: Bars, options: SideOptions = {}): StockSide {
  const adjusted = adjustIntradayForSplits(halfHourly, daily);
  return {
    hourly: researchStockPoints({ halfHourly: adjusted, daily, fetchedAt: SETTLED, end: null }).hourly,
    series: outcomeSeries(adjusted, options),
  };
}

/** The benchmark's hourly closes as the page reads them (benchmarkPoints), and its outcome bars (as stockSide). */
export function benchmarkSide(symbol: string, { halfHourly, daily }: Bars, options: SideOptions = {}): StockSide {
  const adjusted = adjustIntradayForSplits(halfHourly, daily);
  return {
    hourly: benchmarkPoints(symbol, adjusted, daily, SETTLED, SETTLED).hourly,
    series: outcomeSeries(adjusted, options),
  };
}

/** When each outcome was listed: an unknown open counts as always listed. */
const listedAt = (o: StoredOutcome) => o.openTime ?? -Infinity;

/**
 * The front event's rows against the stock for one period. E at each hour is the engine's
 * (lib/expected/engine.ts), from the outcomes mapped as the page maps them, but only those listed
 * by the decision time: an outcome listed during the period starts a new segment.
 */
export function eventPeriod(period: MeetingPeriod, event: EventData, stockHourly: readonly TimePoint[]): ReplayPeriod {
  const listings = [...new Set(event.outcomes.map(listedAt))].filter((t) => t > period.from && t < period.to).sort((a, b) => a - b);
  const starts = [period.from, ...listings];
  const segments: ReplaySegment[] = starts.map((from, i) => {
    const to = i + 1 < starts.length ? starts[i + 1] : period.to;
    return { from: i === 0 ? -Infinity : from, rows: segmentRows(event, from, to, stockHourly) };
  });
  return { meeting: event.ticker, from: period.from, to: period.to, segments };
}

/** Rows for decisions in [from, to), from the outcomes listed by `from`. */
function segmentRows(event: EventData, from: number, to: number, stockHourly: readonly TimePoint[]): ResearchRow[] {
  const listed = event.outcomes.filter((o) => listedAt(o) <= from);
  const start = from - TRACK_RECORD.windowDays * DAY_MS;
  const stock = stockHourly.filter((p) => p.t > start - DAY_MS && p.t < to);
  const mapping = mapEvent(
    listed.map((o) => o.raw),
    null,
  );
  if (mapping.outcomes.length === 0) return buildExpectedRows({ stock, marks: [], resolution: "hourly" });
  const meta = new Map(listed.map((o) => [o.ticker, o]));
  const outcomes = mapping.outcomes.map((o) => {
    const m = meta.get(o.ticker)!;
    return new Outcome(storedOutcome({ ticker: o.ticker, value: o.value, openTime: m.openTime, closeTime: m.closeTime }, event.history));
  });
  const marks = expectedAt(outcomes, hourlyMarks(start - DAY_MS, to));
  return buildExpectedRows({ stock, marks, resolution: "hourly" });
}
