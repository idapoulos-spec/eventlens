// Each event's surprise for the surprise study (docs/prereg/surprise-study.md): the number BLS
// reported minus Kalshi's expected value at the last valid hour before the 8:30 AM release. The
// expected value is the page's own (the series' ladder rules, out-of-order hours dropped, the jobs
// ladder's no-quote rule), from the outcomes as the page maps them and their stored history. Kalshi
// data only: no stock price is read here. Pure, so the inventory script and the real run compute it
// the same way, and tests build its inputs directly.

import { lastValid } from "@/lib/expected/analysis";
import { hourlyMarks, LOOKBACK_MS, Outcome } from "@/lib/expected/engine";
import { storedOutcome } from "@/lib/expected/history";
import { ladderAt, type LadderContract } from "@/lib/expected/ladder";
import { LADDERS } from "@/lib/expected/ladders";
import { reportedThousands } from "@/lib/expected/payrolls";
import { beforeRelease } from "@/lib/expected/releases";
import type { LadderKind } from "@/lib/expected/series";
import type { StoredHistory, StoredOutcome } from "@/lib/expected/store";
import type { RawMarket } from "@/lib/kalshi/types";
import { timeZoneOffsetMs } from "@/lib/market-data/session";

const NEW_YORK = "America/New_York";
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const SURPRISE_RULES = {
  /** The release, New York time: BLS publishes CPI and the jobs report at 8:30 AM. */
  releaseHour: 8,
  releaseMinute: 30,
  /** Kalshi's last close must fall in the half hour up to the release, on a weekday. */
  closeWithinMs: 30 * MINUTE_MS,
  /** E's mark must be at or after this hour, New York time, on the day before the release (the staleness cap). */
  capHour: 16,
  /** How far back the last valid mark is looked for, so a stale one can be reported. */
  searchMs: 7 * DAY_MS,
} as const;

/** Why an event has no surprise. */
export type SurpriseProblem =
  /** Kalshi's last close isn't in the half hour before 8:30 AM on a weekday, so the release can't be read from it. */
  | "close_off_morning"
  /** The strikes can't be read, so there's no expected value. */
  | "unreadable"
  /** Some strike hasn't settled. */
  | "not_settled"
  /** The number is past an end of the ladder (or between strikes more than a tick apart), and Kalshi gives no exact value. */
  | "no_exact_number"
  /** Kalshi's exact value disagrees with how the strikes settled, or the strikes settled out of order. */
  | "reported_mismatch"
  /** No hour in the week before the release has an expected value. */
  | "no_valid_mark"
  /** The last hour with an expected value is before 16:00 New York the day before the release. */
  | "stale";

export interface EventSurprise {
  ticker: string;
  kind: LadderKind;
  /** Kalshi's first close, limited to the release (closeBeforeRelease). */
  close: number | null;
  /** 8:30 AM New York on the close's morning. */
  release: number | null;
  /** The earliest mark the expected value may come from: 16:00 New York the day before the release. */
  capStart: number | null;
  /** The last mark before the release with an expected value, within SURPRISE_RULES.searchMs. */
  lastValid: number | null;
  /** The expected value there, in the series' unit (bp for CPI, thousands for jobs), when it passes the cap. */
  expected: number | null;
  /** The number reported, in the same unit, and where it was read from. */
  reported: number | null;
  reportedFrom: "expiration" | "strikes" | null;
  /** reported − expected: positive is hotter inflation or stronger hiring. */
  surprise: number | null;
  problem: SurpriseProblem | null;
}

const time = (iso: string | null | undefined) => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? ms : null;
};

/** A New York wall-clock time (hour, minute) on the New York date `days` after the one containing `t`. */
function newYorkWallClock(t: number, days: number, hour: number, minute: number): number {
  const local = new Date(t + timeZoneOffsetMs(t, NEW_YORK));
  const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days, hour, minute);
  // Two corrections, so a wall time just after a DST switch still lands exactly.
  const first = wall - timeZoneOffsetMs(wall, NEW_YORK);
  return wall - timeZoneOffsetMs(first, NEW_YORK);
}

/**
 * The release (8:30 AM New York) on the morning of Kalshi's close, and the staleness cap's start
 * (16:00 New York the day before), or null when the close isn't in the half hour before the release
 * on a weekday.
 */
export function releaseOf(close: number): { release: number; capStart: number } | null {
  const release = newYorkWallClock(close, 0, SURPRISE_RULES.releaseHour, SURPRISE_RULES.releaseMinute);
  const day = new Date(release + timeZoneOffsetMs(release, NEW_YORK)).getUTCDay();
  if (day === 0 || day === 6 || close > release || close < release - SURPRISE_RULES.closeWithinMs) return null;
  return { release, capStart: newYorkWallClock(close, -1, SURPRISE_RULES.capHour, 0) };
}

/** The stored history an event's surprise needs: the search window, plus the engine's 7-day lookback before it. */
export function historyRange(close: number): { from: number; to: number } {
  const release = newYorkWallClock(close, 0, SURPRISE_RULES.releaseHour, SURPRISE_RULES.releaseMinute);
  return { from: release - SURPRISE_RULES.searchMs - LOOKBACK_MS - HOUR_MS, to: release };
}

export interface SettledStrike {
  /** The strike in the series' unit. */
  value: number;
  result: string | null;
  expiration: string | null;
}

/** Kalshi's expiration value in the series' unit, or null if it doesn't read as one. CPI's is a percentage change; the jobs ladder's a count of jobs. */
function expirationValue(kind: LadderKind, text: string | null): number | null {
  if (kind === "payrolls") return reportedThousands(text);
  const m = /^(-?\d+(?:\.\d+)?)%?$/.exec(text?.trim() ?? "");
  return m ? Math.round(Number(m[1]) * 100) : null;
}

/**
 * The number an event reported, in the series' unit: Kalshi's expiration value when it reads as one
 * and agrees with how every strike settled, otherwise the strikes' results when they pin it to one
 * number (the top YES strike and the next one a tick apart).
 */
export function exactReported(kind: LadderKind, strikes: SettledStrike[]): { value: number; from: "expiration" | "strikes" } | { value: null; problem: SurpriseProblem } {
  const sorted = [...strikes].sort((a, b) => a.value - b.value);
  if (sorted.length === 0 || sorted.some((s) => s.result !== "yes" && s.result !== "no")) return { value: null, problem: "not_settled" };
  const yes = sorted.filter((s) => s.result === "yes").length;
  // Every YES strike is below every NO strike.
  if (sorted.some((s, i) => (s.result === "yes") !== i < yes)) return { value: null, problem: "reported_mismatch" };
  const settlesAs = (x: number) => sorted.every((s) => (s.result === "yes") === x > s.value);
  const values = [...new Set(sorted.map((s) => expirationValue(kind, s.expiration)).filter((v): v is number => v !== null))];
  if (values.length > 1) return { value: null, problem: "reported_mismatch" };
  if (values.length === 1) return settlesAs(values[0]) ? { value: values[0], from: "expiration" } : { value: null, problem: "reported_mismatch" };
  if (yes === 0 || yes === sorted.length) return { value: null, problem: "no_exact_number" };
  const below = sorted[yes - 1].value;
  const above = sorted[yes].value;
  return Math.abs(above - below - LADDERS[kind].tick) < 1e-9 ? { value: above, from: "strikes" } : { value: null, problem: "no_exact_number" };
}

/**
 * An event's surprise from its stored markets and their hourly history (covering historyRange). E is
 * the page's: the series' ladder rules over the outcomes as the page maps them, closing no later
 * than the release (beforeRelease), from candles ending at or before each mark.
 */
export function eventSurprise(ticker: string, kind: LadderKind, stored: readonly StoredOutcome[], history: StoredHistory): EventSurprise {
  const markets = beforeRelease(stored.map((o) => o.raw));
  const closes = markets.map((m) => time(m.close_time)).filter((t): t is number => t !== null);
  const close = closes.length > 0 ? Math.min(...closes) : null;
  const base: EventSurprise = { ticker, kind, close, release: null, capStart: null, lastValid: null, expected: null, reported: null, reportedFrom: null, surprise: null, problem: null };
  const times = close === null ? null : releaseOf(close);
  if (close === null || times === null) return { ...base, problem: "close_off_morning" };
  const withTimes = { ...base, ...times };

  const rules = LADDERS[kind];
  const mapping = rules.map(markets as LadderContract[]);
  if (mapping.outcomes.length === 0) return { ...withTimes, problem: "unreadable" };
  const byTicker = new Map<string, RawMarket>(markets.map((m) => [m.ticker, m]));

  const reported = exactReported(
    kind,
    mapping.outcomes.map((o) => {
      const m = byTicker.get(o.ticker)!;
      return { value: o.value, result: m.result || null, expiration: (m as { expiration_value?: string | null }).expiration_value ?? null };
    }),
  );

  const outcomes = mapping.outcomes.map((o) => {
    const m = byTicker.get(o.ticker)!;
    return new Outcome(storedOutcome({ ticker: o.ticker, value: o.value, openTime: time(m.open_time), closeTime: time(m.close_time) }, history));
  });
  const marks = ladderAt(outcomes, hourlyMarks(times.release - SURPRISE_RULES.searchMs, times.release - 1), rules.tick, undefined, rules.ends, rules.needsQuote);
  const last = lastValid(marks);
  const withMark = { ...withTimes, lastValid: last?.t ?? null };
  if (reported.value === null) return { ...withMark, problem: reported.problem };
  const withReported = { ...withMark, reported: reported.value, reportedFrom: reported.from };
  if (last === null) return { ...withReported, problem: "no_valid_mark" };
  if (last.t < times.capStart) return { ...withReported, problem: "stale" };
  return { ...withReported, expected: last.value, surprise: reported.value - last.value! };
}
