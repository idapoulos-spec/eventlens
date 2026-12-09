// Why a CPI or jobs event's event study can't say anything, in plain English. The market-adjusted
// study's beta comes only from quiet times, away from the jumps, and CPI's expected value can jump
// too often to leave enough of them. The jobs number's daily jumps are the opposite: so rare that a
// study often counts none. Null for every other variable, whose pages keep their own wording.

import { COMPUTE_SETTINGS } from "@/lib/analytics/panel";
import type { Resolution } from "@/lib/analytics/research";
import type { EventStudy } from "@/lib/analytics/event-study";
import type { KalshiVariable } from "@/lib/analytics/variable";
import { settingsOf } from "@/lib/expected/variable";
import { lowerFirst } from "./parts";

/** A jump size in the series' words: "0.03 points" for CPI's 3 bp, "20 thousand jobs" for the jobs number. */
const jumpText = (variable: KalshiVariable, threshold: number) => {
  const { divisor, unit } = settingsOf(variable)!.jump;
  return `${threshold / divisor} ${unit}`;
};

export function tooFewQuiet(o: { variable: KalshiVariable; stock: string; benchmark: string; threshold: number; resolution: Resolution }): { title: string; message: string } | null {
  if (!settingsOf(o.variable)) return null;
  const unit = o.resolution === "daily" ? "days" : "hours";
  const bars = COMPUTE_SETTINGS[o.resolution].eventBars;
  return {
    title: `The event study can’t run: too few quiet ${unit}`,
    message:
      `It needs at least 10 quiet trading ${unit} to learn how ${o.stock} usually moves with ${o.benchmark}. ` +
      `A quiet one has no jump within ${bars} trading ${unit} of it. ` +
      `Here ${lowerFirst(o.variable.text.value)} jumped by ${jumpText(o.variable, o.threshold)} or more too often to leave that many. ` +
      "Try a larger jump size, or Raw returns.",
  };
}

/** The same reason, where the adjusted figures would be in a table. */
export const missingPaths = (variable: KalshiVariable, resolution: Resolution) =>
  settingsOf(variable)
    ? `The event study’s beta-adjusted figures are missing because there are too few quiet ${resolution === "daily" ? "days" : "hours"} between jumps.`
    : "Too few intervals fall outside the jump windows to estimate the event study’s beta, so its beta-adjusted paths are missing.";

/**
 * Why a jobs event's study has nothing to show: no jump it could count, where the series says such
 * jumps are rare (SeriesSettings.rareJumps). Null when it counted any, and for every other variable.
 */
export function tooFewJumps(o: { variable: KalshiVariable; study: EventStudy; threshold: number; resolution: Resolution }): { title: string; message: string } | null {
  const rare = settingsOf(o.variable)?.rareJumps;
  const { study } = o;
  if (!rare || study.rises.n + study.falls.n > 0) return null;
  const unit = o.resolution === "daily" ? "day" : "hour";
  const subject = lowerFirst(o.variable.text.value);
  const size = `${jumpText(o.variable, o.threshold)} or more in one ${unit}`;
  const n = study.detected;
  const found =
    n === 0
      ? `In this window, ${subject} never moved by ${size}.`
      : `In this window, ${subject} moved by ${size} ${n === 1 ? "once, but that jump was" : `${n} times, but each jump was`} too close to the window’s edge or to missing prices to study.`;
  const why = rare[o.resolution];
  const tryText = o.resolution === "daily" ? "Try a smaller jump size, or hourly results." : "Try a smaller jump size.";
  return {
    title: "Too few jumps for an event study",
    message: `${found} ${why ? `${why} ` : ""}${tryText} The correlation tests don’t need jumps.`,
  };
}
