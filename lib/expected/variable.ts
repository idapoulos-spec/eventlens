// What Research studies for a whole event: its expected value, with its series' own jump sizes, size
// step, and default results. Plain data, so a server page can hand it to Research. The statistics
// (lib/analytics) don't depend on any of it.

import type { Resolution } from "@/lib/analytics/research";
import { expectedVariable, type KalshiVariable } from "@/lib/analytics/variable";
import type { EventAnalysis } from "./types";

/** What differs from a Fed decision's defaults. */
export interface SeriesSettings {
  /** The results the panel opens on. */
  resolution: Resolution;
  /** The "How big?" size: quoted per this many units of the variable, and what that is in words. */
  size: { scale: number; per: string; step: string };
  /** What the bottom line adds to its limits. */
  caution: string;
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
};

export function eventVariable(event: Pick<EventAnalysis, "unit" | "label" | "ladder">): KalshiVariable | SeriesVariable {
  const variable = expectedVariable(event);
  if (!event.ladder) return variable;
  return { ...variable, thresholds: [0.5, 1, 2, 3, 5], defaultThreshold: { hourly: 1, daily: 3 }, series: CPI_SETTINGS };
}
