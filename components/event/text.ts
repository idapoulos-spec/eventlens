// Words for an event analysis, shared by its panel, charts, and Research.

import { EVENT_PROBLEM_TEXT, UNMAPPED_TEXT } from "@/lib/expected/mapping";
import type { CurrentRule, EventAnalysis, ExpectedNow } from "@/lib/expected/types";
import { formatSigned } from "@/lib/format";

/** E in its unit with a sign, e.g. "−12.3 bp". */
export const formatExpected = (value: number | null, unit: string, digits = 1) => formatSigned(value, digits, ` ${unit}`);

/** Whether an event is a monthly jobs ladder, whose numbers are in thousands of jobs. Any other ladder is CPI's. */
export const isJobs = (event: Pick<EventAnalysis, "ladder">) => event.ladder?.kind === "payrolls";

/** A jobs level, in thousands: "+81.4k jobs", or "+80k" where space is short (a chart's axis). */
export const formatJobs = (value: number | null, digits = 1, short = false) => formatSigned(value, digits, short ? "k" : "k jobs");

/**
 * A level of E: "−12.3 bp" for a Fed decision; "+0.27%" for CPI, whose numbers are kept in hundredths
 * of a point; "+81.4k jobs" for jobs, in thousands.
 */
export const formatLevel = (event: Pick<EventAnalysis, "unit" | "ladder">, value: number | null, digits = 1) =>
  isJobs(event) ? formatJobs(value) : event.ladder ? formatSigned(value === null ? null : value / 100, 2, "%") : formatExpected(value, event.unit, digits);

/** What a settled ladder's number is called, for "Kalshi counted … as": CPI's change or the jobs number. */
export const reportedName = (event: Pick<EventAnalysis, "ladder">) => (isJobs(event) ? "the monthly jobs number" : "the monthly CPI change");

/** What the chances card shows for a ladder. */
export const chancesSubtitle = (event: Pick<EventAnalysis, "ladder">) =>
  isJobs(event) ? "The chance the jobs number lands in each range" : "The chance of each reported monthly CPI change";

export const MISSING_TEXT: Record<NonNullable<ExpectedNow["missing"]>, string> = {
  after_close: "the first outcome has closed",
  not_open: "no outcome was open",
  sum_out_of_range: "the open outcomes’ probabilities summed outside 0.80–1.20",
  coverage: "the collected history has a gap there",
  out_of_order: "a higher strike’s chance was more than 5¢ above the one below it",
  too_few_strikes: "only one strike was open, so there was no gap to measure the ends by",
  no_quote: "no strike had a usable quote, so every chance came from the rules for strikes without one",
  stale_quote: "an outcome had no usable quote for 7 days and was last above 5¢",
  history_incomplete: "an outcome had no usable quote in the loaded history, and what came before it wasn’t loaded",
  unmapped: "not every outcome could be given a value",
};

export const RULE_TEXT: Record<CurrentRule, string> = {
  1: "midpoint",
  2: "half the ask (no bid)",
  3: "halfway from bid to $1 (no ask)",
  "4_zero": "no quote: counts as 0",
  "4_one": "no quote: counts as 1",
  stale_quote: "no quote for 7 days, last above 5¢",
  history_incomplete: "no quote in the loaded history",
  coverage: "gap in the history",
  not_open: "not open",
};

/** The definition and rules behind E, for captions. */
export function definitionText({ unit, label, ladder }: Pick<EventAnalysis, "unit" | "label" | "ladder">): string {
  if (ladder?.kind === "payrolls") return JOBS_DEFINITION(label);
  if (ladder) {
    return (
      `E, ${label}, is the lowest strike plus, for each strike, the 0.1 points to the next one times the chance of being above it. ` +
      "A result past either end of the strikes counts as that end, so E understates extreme outcomes. Changes in E are more reliable than its level: next to Kalshi’s exact-value CPI markets (KXECONSTATCPI), a day’s change is a median 0.012 points off, and the level 0.033. Their direction is less certain. When E jumped by 0.03 points or more in a day, those markets moved the same way 33 times out of 54, and the opposite way 16 times. From hour to hour, they moved the opposite way as often as the same way. Each chance is the " +
      "bid/ask midpoint of the hour’s closing book, half the ask without a bid, or halfway from the bid to $1 without an ask; a " +
      "strike without a usable quote in the last 7 days counts as 0 if it was last at most 5¢, or as 1 if it was last at least 95¢. " +
      "E is missing, never carried over, when a higher strike’s chance is more than 5¢ above the one below it, when a quote is " +
      "stale, when the collected history has a gap, and from the first close or the 8:30 AM release on. Changes are in basis " +
      "points: 1 bp is 0.01 percentage points."
    );
  }
  return (
    `E, ${label}, is Σ pᵢ·vᵢ / Σ pᵢ over the outcomes open at the time: each outcome’s value v in ${unit} (a cut is negative; ` +
    `“more than X” counts as the next 25 ${unit} step), weighted by its probability p. p is the bid/ask midpoint of the hour’s ` +
    "closing book, half the ask without a bid, or halfway from the bid to $1 without an ask; an outcome without a usable " +
    "quote in the last 7 days counts as 0 if it was last at most 5¢. E is missing, never carried over, when Σp is outside " +
    "0.80–1.20, when an outcome’s quote is stale, when the collected history has a gap, and from the first outcome’s close on."
  );
}

/** Why the event has no E at all: its problem, or each unmapped outcome and why. */
export function unmappedText(event: Pick<EventAnalysis, "problem" | "outcomes">): string | null {
  if (event.problem) return `${EVENT_PROBLEM_TEXT[event.problem]}.`;
  const unmapped = event.outcomes.filter((o) => o.unmapped !== null);
  if (unmapped.length === 0) return null;
  return `${unmapped.map((o) => `${o.ticker} (“${o.label}”): ${UNMAPPED_TEXT[o.unmapped!]}`).join("; ")}.`;
}

/** The jobs ladder's definition and rules (docs/prereg/kxpayrolls-rules.md), in plain words. */
const JOBS_DEFINITION = (label: string) =>
  `E, ${label}, adds up each range of numbers BLS could report times its chance. ` +
  "A range between two strikes gets the drop in the chance from one strike to the next, and counts at its middle. " +
  "A number past the lowest or highest strike counts as half a step past it, where a step is the wider of the two gaps nearest that end. " +
  "So E understates extreme months: February 2026’s number was −92,000, far below the lowest strike of −25,000. " +
  "Kalshi has no market on the exact number, so there’s nothing to check E against. " +
  "Each chance is the bid/ask midpoint of the hour’s closing book, half the ask without a bid, or halfway from the bid to $1 without an ask; a " +
  "strike without a usable quote in the last 7 days counts as 0 if it was last at most 5¢, or as 1 if it was last at least 95¢. " +
  "E is missing, never carried over, when no strike has a usable quote, when a higher strike’s chance is more than 5¢ above the one below it, " +
  "when a quote is stale, when the collected history has a gap, and from the first close or the 8:30 AM release on. " +
  "Daily moves of 20 thousand jobs or more are rare: the median event has just one, so the event study often has too few to say anything. " +
  "Values and changes are in thousands of jobs.";
