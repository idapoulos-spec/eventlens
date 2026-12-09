// What Research studies for a whole event: its expected value, with its series' own jump sizes, size
// step, and default results. Plain data, so a server page can hand it to Research. The statistics
// (lib/analytics) don't depend on any of it.

import type { Resolution } from "@/lib/analytics/research";
import { expectedVariable, type KalshiVariable } from "@/lib/analytics/variable";
import { PAYROLLS_CHOICES } from "./payrolls";
import type { EventAnalysis } from "./types";

/** What differs from a Fed decision's defaults. */
export interface SeriesSettings {
  /** The results the panel opens on. */
  resolution: Resolution;
  /** The "How big?" size: quoted per this many units of the variable, and what that is in words. */
  size: { scale: number; per: string; step: string };
  /** What the bottom line adds to its limits. */
  caution: string;
  /** A jump size in words: the size ÷ `divisor`, then `unit` ("0.03 points" for CPI's 3 bp). */
  jump: { divisor: number; unit: string };
  /**
   * Set where jumps at a resolution's default size are rare enough that an event study often counts
   * none (the jobs ladder's daily ones): why, in a sentence, for the page to say instead of a blank chart.
   */
  rareJumps?: Partial<Record<Resolution, string>>;
}

export interface SeriesVariable extends KalshiVariable {
  series: SeriesSettings;
}

export const settingsOf = (variable: KalshiVariable): SeriesSettings | null => ("series" in variable ? (variable as SeriesVariable).series : null);

/** The results a link or a new page opens on: hourly, unless the series says otherwise. */
export const openingResolution = (variable: KalshiVariable): Resolution => settingsOf(variable)?.resolution ?? "hourly";

/** Monthly CPI: 0.01 points hourly and 0.03 daily (docs/prereg/kxcpi-rules.md), and daily results, since the release falls before the market opens. */
const CPI_SETTINGS: SeriesSettings = {
  resolution: "daily",
  size: { scale: 10, per: "0.1-point rise", step: "a 0.1-percentage-point rise in {subject}, the smallest step CPI is reported in" },
  caution: "The evidence rating hasn’t been checked by simulation for CPI.",
  jump: { divisor: 100, unit: "points" },
};

/**
 * Monthly jobs: 2 thousand jobs hourly and 20 thousand daily (docs/prereg/kxpayrolls-rules.md), and
 * daily results, since the 8:30 AM release falls before the market opens. Daily jumps that size are
 * rare: the median event had 1.
 */
const PAYROLLS_SETTINGS: SeriesSettings = {
  resolution: "daily",
  size: { scale: 10, per: "10,000-job rise", step: "a rise of 10,000 jobs in {subject}" },
  caution: "The evidence rating hasn’t been checked by simulation for jobs reports.",
  jump: { divisor: 1, unit: "thousand jobs" },
  rareJumps: { daily: "Daily moves that large are rare for jobs events: the median event has just one." },
};

export function eventVariable(event: Pick<EventAnalysis, "unit" | "label" | "ladder">): KalshiVariable | SeriesVariable {
  const variable = expectedVariable(event);
  if (!event.ladder) return variable;
  if (event.ladder.kind === "payrolls") {
    return {
      ...variable,
      // The sizes the rules tried, hourly and daily (JUMP_RULES), with the chosen ones as defaults.
      thresholds: [0.5, 1, 2, 3, 5, 10, 20],
      defaultThreshold: PAYROLLS_CHOICES.jumps,
      csv: { value: "kalshi_expected_k_jobs", change: "expected_change_k_jobs" },
      text: { ...variable.text, perUnit: `each 1,000-job rise in ${event.label}` },
      series: PAYROLLS_SETTINGS,
    };
  }
  return { ...variable, thresholds: [0.5, 1, 2, 3, 5], defaultThreshold: { hourly: 1, daily: 3 }, series: CPI_SETTINGS };
}
