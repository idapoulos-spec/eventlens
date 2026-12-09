// Which monthly CPI events are studied: the rules in docs/prereg/kxcpi-rules.md, fixed before any
// stock data was loaded for CPI. An event left out still shows its Kalshi prices. Pure.

import { timeZoneOffsetMs } from "@/lib/market-data/session";
import { mapLadder, type LadderContract } from "./ladder";
import type { EventMapping } from "./mapping";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const CPI_RULES = {
  /** Fewer strikes than this: the ladder is too short for an expected value. */
  minStrikes: 5,
  /** The smallest share of trading hours with an expected value. */
  minCoverage: 0.5,
  /** The share is measured over this long before the event ends, or since it opened if that's later. */
  coverageDays: 90,
} as const;

/** The 2025 shutdown's months: BLS never published October's CPI, and November's was the next release. */
export const CPI_SHUTDOWN = new Set(["KXCPI-25OCT", "KXCPI-25NOV"]);

/** CPI is reported to 0.1 of a percentage point, and Kalshi's strikes are that far apart. */
export const CPI_TICK = 0.1;

/** A top of the hour from 10 AM to 4 PM New York time on a weekday: the hourly results' times, holidays included. */
export function isTradingHour(t: number): boolean {
  const local = new Date(t + timeZoneOffsetMs(t, "America/New_York"));
  const day = local.getUTCDay();
  const hour = local.getUTCHours();
  return t % HOUR_MS === 0 && day !== 0 && day !== 6 && hour >= 10 && hour <= 16;
}

export interface Coverage {
  valid: number;
  hours: number;
}

/** How many of the trading hours before `end` have an expected value, from its hourly marks: over the last `days` (CPI's 90 unless a series says otherwise). */
export function coverageOf(marks: { t: number; value: number | null }[], opened: number, end: number, days: number = CPI_RULES.coverageDays): Coverage {
  const from = Math.max(opened, end - days * DAY_MS);
  const hours = marks.filter((m) => m.t >= from && m.t < end && isTradingHour(m.t));
  return { valid: hours.filter((m) => m.value !== null).length, hours: hours.length };
}

/** Whether at least `min` of the hours have a value (CPI's half unless a series says otherwise). */
export const enoughCoverage = ({ valid, hours }: Coverage, min: number = CPI_RULES.minCoverage) => hours > 0 && valid / hours >= min;

// ---- In the app: values in hundredths of a point, like the Fed's ----

/** CPI's tick in the series' unit (bp). */
export const CPI_TICK_BP = 10;

/** An event's strikes in bp, lowest first (mapLadder reads them in points). */
export function mapCpi(contracts: LadderContract[]): EventMapping {
  const mapping = mapLadder(contracts);
  return { ...mapping, outcomes: mapping.outcomes.map((o) => ({ ...o, value: Math.round(o.value * 100) })) };
}

/** A CPI change in bp as it's reported: "0.3%", "−0.1%". */
export const cpiText = (bp: number) => `${(bp / 100).toFixed(1)}%`.replace("-", "−");

/** Why an event is left out before any of its history is read, or null. */
export function listedExclusion(event: string, strikes: number): string | null {
  if (strikes < CPI_RULES.minStrikes) return `It has only ${strikes} ${strikes === 1 ? "strike" : "strikes"} (the levels Kalshi takes bets on), and an expected value needs at least ${CPI_RULES.minStrikes}.`;
  if (CPI_SHUTDOWN.has(event)) return "The 2025 government shutdown disrupted this month’s report: October’s CPI was never published, and November’s was the next one out.";
  return null;
}

/** Why an event with this coverage is left out, or null: at least `min` of its trading hours need a value (CPI's half unless a series says otherwise). */
export const coverageExclusion = (c: Coverage, min: number = CPI_RULES.minCoverage) =>
  enoughCoverage(c, min)
    ? null
    : c.hours === 0
      ? "It has no trading hours yet."
      : `Only ${Math.floor((100 * c.valid) / c.hours)}% of its trading hours have an expected value. At least ${min * 100}% is needed for a fair comparison.`;

/** The number an event settled on, from each strike's result: "0.3%"; null until every strike has settled. */
export function reportedNumber(strikes: { value: number; result: string | null }[]): string | null {
  const sorted = [...strikes].sort((a, b) => a.value - b.value);
  if (sorted.length === 0 || sorted.some((s) => s.result !== "yes" && s.result !== "no")) return null;
  const yes = sorted.filter((s) => s.result === "yes");
  if (yes.length === 0) return `${cpiText(sorted[0].value)} or less`;
  const top = yes[yes.length - 1].value;
  return top === sorted[sorted.length - 1].value ? `above ${cpiText(top)}` : cpiText(top + CPI_TICK_BP);
}
