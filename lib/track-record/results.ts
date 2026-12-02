// The track record's frozen results file (lib/track-record/results-v1.json): what the one real run
// found, as aggregates and a per-signal list of date, event, ticker, lean, and hit or miss. It holds
// no price, price series, or per-signal return (Twelve Data's license); results.test.ts checks that.

import type { Moment } from "@/lib/analytics/track-record";
import type { ScoredOnset, TrackRecordScore } from "@/lib/analytics/track-record-stats";
import { DISPLAY_TIME_ZONE } from "@/lib/format";

export interface TrackRecordSignal {
  /** The New York date and hour of the window's last row: "2025-09-17 14:00". */
  date: string;
  event: string;
  ticker: string;
  lean: "Buy" | "Sell";
  /** Right (true) or wrong (false) at 1 and 5 trading sessions; null if it couldn't be scored. */
  hit1: boolean | null;
  hit5: boolean | null;
}

export interface TrackRecordResults {
  version: 1;
  /** The pre-registration and the commit that added it, and the commit of the code that ran. */
  prereg: { file: string; commit: string };
  code: string;
  /** When the run finished (ISO, UTC). */
  ranAt: string;
  scope: {
    /** The included meeting periods' events, oldest first, and the first and last decision times (ISO). */
    events: string[];
    from: string;
    to: string;
    stocks: string[];
    benchmark: string;
    /** The page's defaults the signal ran on. */
    settings: string;
  };
  /** Bars fetched per symbol (counts only), and Twelve Data requests in all. */
  data: { bars: Record<string, { halfHourly: number; daily: number }>; requests: number };
  /** The data deviation of 2026-12-01, decided before any statistic (docs/prereg/signal-track-record-results.md). */
  deviations: {
    date: string;
    /** NYSE early closes in the span: outcomes use no bar after 13:00 on them. */
    earlyCloses: string[];
    /** Symbols fetched twice to confirm their gaps, and the gaps both fetches had (symbol, date, time). */
    refetched: string[];
    gaps: { symbol: string; date: string; time: string }[];
    /** The sessions the prereg's check flagged, and the scored onsets entered or left on them (counted before any outcome). */
    flaggedSessions: string[];
    affectedOnsets: number;
  };
  moments: {
    /** Every stock's every moment. */
    total: number;
    /** Moments where the frozen signal was computed (the rest held by the prefilter). */
    computed: number;
    /** Hours with a lean, onsets or not. */
    leanHours: number;
    /** The share of moments that held. */
    holdRate: number;
    /** Which rule decided each moment ("prefilter" for those not computed). */
    rules: Record<string, number>;
  };
  score: TrackRecordScore;
  signals: TrackRecordSignal[];
}

const NY_HOUR = new Intl.DateTimeFormat("en-CA", { timeZone: DISPLAY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });

/** "YYYY-MM-DD HH:00" in New York. */
export function newYorkHourLabel(t: number): string {
  const parts = Object.fromEntries(NY_HOUR.formatToParts(t).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:00`;
}

/** Hit or miss from a return held in memory: right when its sign matches the lean (zero is wrong). */
const hit = (direction: 1 | -1, r: number | null) => (r === null ? null : direction * r > 0);

/** The per-signal list: one entry per onset, in time order, with no number in it. */
export function signalList(onsets: readonly (ScoredOnset & { t: number })[]): TrackRecordSignal[] {
  return [...onsets]
    .sort((a, b) => a.t - b.t || a.ticker.localeCompare(b.ticker))
    .map((o) => ({
      date: newYorkHourLabel(o.t),
      event: o.meeting,
      ticker: o.ticker,
      lean: o.direction === 1 ? "Buy" : "Sell",
      hit1: hit(o.direction, o.returns[0]),
      hit5: hit(o.direction, o.returns[1]),
    }));
}

/** The moments' counts. */
export function momentCounts(moments: readonly Moment[]): TrackRecordResults["moments"] {
  const rules: Record<string, number> = {};
  for (const m of moments) rules[m.rule] = (rules[m.rule] ?? 0) + 1;
  const holds = moments.filter((m) => m.label === "hold").length;
  return {
    total: moments.length,
    computed: moments.length - (rules.prefilter ?? 0),
    leanHours: moments.length - holds,
    holdRate: moments.length ? holds / moments.length : 0,
    rules,
  };
}
