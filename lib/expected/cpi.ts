// Which monthly CPI events are studied: the rules in docs/prereg/kxcpi-rules.md, fixed before any
// stock data was loaded for CPI. An event left out still shows its Kalshi prices. Pure.

import { timeZoneOffsetMs } from "@/lib/market-data/session";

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

/** How many of the trading hours before `end` have an expected value, from its hourly marks. */
export function coverageOf(marks: { t: number; value: number | null }[], opened: number, end: number): Coverage {
  const from = Math.max(opened, end - CPI_RULES.coverageDays * DAY_MS);
  const hours = marks.filter((m) => m.t >= from && m.t < end && isTradingHour(m.t));
  return { valid: hours.filter((m) => m.value !== null).length, hours: hours.length };
}

export const enoughCoverage = ({ valid, hours }: Coverage) => hours > 0 && valid / hours >= CPI_RULES.minCoverage;
