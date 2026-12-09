// The monthly jobs report's events (KXPAYROLLS, and the older PAYROLLS-… and PROLLS-… tickers): how
// their strikes are read, what a jobs number past either end of the ladder counts as, and which events
// are studied. The rules are in docs/prereg/kxpayrolls-rules.md, fixed before any stock data was
// loaded for payrolls. Values are in thousands of jobs, the unit BLS reports in. Pure.

import { coverageOf, enoughCoverage, type Coverage } from "./cpi";
import { mapLadder, type EndStep, type EndSteps, type LadderContract, type mapRung } from "./ladder";
import type { EventMapping, UnmappedReason } from "./mapping";

export const PAYROLLS_RULES = {
  /** Fewer strikes than this: the ladder is too short for an expected value. */
  minStrikes: 5,
  /** The smallest share of trading hours with an expected value. */
  minCoverage: 0.5,
  /** The share is measured over this long before the event ends, or since it opened if that's later. */
  coverageDays: 90,
} as const;

/**
 * The 2025 shutdown's months. Kalshi stopped September's and October's markets on their usual
 * release mornings, but BLS published September's number on Nov 20 and October's with November's on
 * Dec 16, 2025, the first report after the shutdown.
 */
export const PAYROLLS_SHUTDOWN = new Set(["KXPAYROLLS-25SEP", "KXPAYROLLS-25OCT", "KXPAYROLLS-25NOV"]);

/** BLS reports the change in whole thousands of jobs, so values step by 1 (thousand). */
export const PAYROLLS_TICK = 1;

/** Section 2: a repair of out-of-order hours is chosen only if every bar holds. */
export const REPAIR_BARS = {
  /** Hourly changes touching a repaired hour, at least. */
  minRepairedChanges: 100,
  /** Jumps may be at most this many times as common next to a repaired hour, hourly and daily. */
  maxJumpRatio: 2,
  /** Daily changes with a repaired 4 PM at either end, at least. */
  minRepairedDays: 30,
} as const;

/** Section 5: the jump sizes tried, in thousands of jobs, and what each must leave. */
export const JUMP_RULES = {
  hourly: [0.5, 1, 2, 3, 5],
  daily: [2, 3, 5, 10, 20],
  /** Hourly: jumps at most this share of hourly changes. */
  maxHourlyShare: 0.05,
  /** Daily: at least this share of events keep at least `minQuietDays` quiet days… */
  minQuietShare: 0.75,
  /** …the fewest the market-adjusted event study needs (MIN_PAIRS in lib/analytics/sample.ts)… */
  minQuietDays: 10,
  /** …where a quiet day has no jump within this many trading days (the daily event window). */
  quietWindow: 5,
} as const;

/**
 * Section 7's results, measured on 2026-12-07 from Kalshi data only: both repairs missed their bars, so
 * out-of-order hours are dropped; jumps are 2 thousand jobs hourly (4.7% of hourly changes) and 20
 * thousand daily (36 of 40 events keep 10 quiet days). `noQuote`: an hour when no open strike has a
 * usable quote has no expected value, a rule added on 2026-12-07 after those results, from Kalshi
 * data only, before any stock data was loaded (section 3). It leaves 37 events studied and changes
 * neither choice.
 */
export const PAYROLLS_CHOICES = {
  outOfOrder: "drop",
  jumps: { hourly: 2, daily: 20 },
  noQuote: true,
} as const;

// ---- Reading the strikes ----

/** A jobs market's contract text, and once it settles, the number BLS reported. */
export type PayrollsContract = LadderContract & { expiration_value?: string | null };

const NUMBER = "(-?\\d{1,3}(?:,\\d{3})+|-?\\d+)";
/** "Above 200,000" (most events). */
const ABOVE = new RegExp(`^Above ${NUMBER}$`);
/** "100,000 or above" (early 2024): at least 100,000, which Kalshi states as above 99,999. */
const AT_LEAST = new RegExp(`^${NUMBER} or above$`);
/** "100,000" (2023). */
const BARE = new RegExp(`^${NUMBER}$`);
/** "Will above 200000 jobs be added in November 2026?" */
const TITLE = /\babove (-?\d+) jobs\b/i;
/** "… non-farm payroll employment is above 200000 as reported by the Bureau of Labor Statistics …" */
const RULES = /\bis above (-?\d+) as reported\b/i;

const jobs = (text: string) => Number(text.replace(/,/g, ""));

/** The strike the YES label states, in jobs: the number the result must be above. */
function labelStrike(label: string): number | null {
  const m = ABOVE.exec(label) ?? BARE.exec(label);
  if (m) return jobs(m[1]);
  const least = AT_LEAST.exec(label);
  return least ? jobs(least[1]) - 1 : null;
}

const stated = (re: RegExp, text: string | null | undefined) => {
  const m = text ? re.exec(text) : null;
  return m ? Number(m[1]) : null;
};

/**
 * One market's strike, in thousands of jobs, or why it has none: its YES label, confirmed by at least
 * one other source and contradicted by none. BLS reports whole thousands, so "above s jobs" is "above
 * ⌊s / 1000⌋ thousand": "100,000 or above" (above 99,999) is above 99 thousand.
 */
export function mapPayrollsRung(contract: PayrollsContract): ReturnType<typeof mapRung> {
  const label = contract.yes_sub_title ?? null;
  const fail = (reason: UnmappedReason) => ({ ok: false as const, outcome: { ticker: contract.ticker, label, reason } });
  const value = label === null ? null : labelStrike(label);
  if (label === null || value === null) return fail("label_unreadable");
  if (contract.strike_type && contract.strike_type !== "greater") return fail("strike_unreadable");
  const strike = contract.floor_strike ?? null;
  const title = stated(TITLE, contract.title);
  const rules = stated(RULES, contract.rules_primary);
  if (strike !== null && strike !== value) return fail("strike_disagrees");
  if (title !== null && title !== value) return fail("title_contradicts");
  if (rules !== null && rules !== value) return fail("rules_contradict");
  if (strike === null && title === null && rules === null) return fail("unconfirmed_without_strike");
  const suffix = /-T(-?\d+)$/.exec(contract.ticker);
  return {
    ok: true,
    outcome: {
      ticker: contract.ticker,
      label,
      value: Math.floor(value / 1000),
      mappedBy: strike !== null ? "strike_and_label" : "label_title_rules",
      suffix: suffix && Number(suffix[1]) === value ? "agrees" : "irregular",
    },
  };
}

/** Every strike of a jobs event in thousands, lowest first; empty, with the reasons, if any can't be read or two share one. */
export const mapPayrolls = (contracts: PayrollsContract[]): EventMapping => mapLadder(contracts, mapPayrollsRung);

// ---- The ends of the ladder ----

/**
 * One more step past each end, as wide as the gap next to it: the wider of the two gaps nearest that
 * end, so one strike Kalshi adds at last month's number (300,000 next to 303,000) can't shrink it.
 * With two strikes, both ends repeat their one gap; with one, there's no gap, so no step.
 */
export const repeatEndGaps: EndSteps = (strikes) => {
  const n = strikes.length;
  if (n < 2) return null;
  const gap = (i: number) => strikes[i + 1] - strikes[i];
  return n === 2 ? { below: gap(0), above: gap(0) } : { below: Math.max(gap(0), gap(1)), above: Math.max(gap(n - 2), gap(n - 3)) };
};

export interface Bucket {
  /** The range of reported numbers: above `above` (null: no lower end) up to and including `upTo` (null: no upper end). */
  above: number | null;
  upTo: number | null;
  /** The chance the number lands in it. */
  chance: number;
  /** What a number in it counts as: the middle of the whole thousands in its step. */
  countsAs: number;
}

/**
 * The ladder as ranges of reported numbers, lowest first: at or below the lowest strike, each gap,
 * and above the highest. E is Σ chance × countsAs, the same as ladderValue with these ends.
 */
export function payrollsBuckets(strikes: number[], p: number[], ends: EndStep, tick = PAYROLLS_TICK): Bucket[] {
  const n = strikes.length;
  const middle = (from: number, width: number) => from + (width + tick) / 2;
  return [
    { above: null, upTo: strikes[0], chance: 1 - p[0], countsAs: middle(strikes[0] - ends.below, ends.below) },
    ...strikes.slice(0, -1).map((s, i) => ({ above: s, upTo: strikes[i + 1], chance: p[i] - p[i + 1], countsAs: middle(s, strikes[i + 1] - s) })),
    { above: strikes[n - 1], upTo: null, chance: p[n - 1], countsAs: middle(strikes[n - 1], ends.above) },
  ];
}

// ---- Which events are studied ----

/** Share of the trading hours with an expected value, over the last 90 days (section 3). */
export const payrollsCoverage = (marks: { t: number; value: number | null }[], opened: number, end: number): Coverage =>
  coverageOf(marks, opened, end, PAYROLLS_RULES.coverageDays);

export const enoughPayrollsCoverage = (c: Coverage) => enoughCoverage(c, PAYROLLS_RULES.minCoverage);

/** The number BLS reported, in thousands, from a settled market's expiration value ("57,000", "-23000"); null if blank or not whole thousands. */
export function reportedThousands(text: string | null | undefined): number | null {
  const trimmed = text?.trim() ?? "";
  if (!/^-?(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(trimmed)) return null;
  const n = jobs(trimmed);
  return n % 1000 === 0 ? n / 1000 : null;
}
