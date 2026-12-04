// Why a CPI event's market-adjusted event study can't run, in plain English. Its beta comes only from
// quiet times, away from the jumps, and CPI's expected value can jump too often to leave enough of
// them. Null for every other variable, whose pages keep their own wording.

import { COMPUTE_SETTINGS } from "@/lib/analytics/panel";
import type { Resolution } from "@/lib/analytics/research";
import type { KalshiVariable } from "@/lib/analytics/variable";
import { settingsOf } from "@/lib/expected/variable";
import { lowerFirst } from "./parts";

export function tooFewQuiet(o: { variable: KalshiVariable; stock: string; benchmark: string; threshold: number; resolution: Resolution }): { title: string; message: string } | null {
  if (!settingsOf(o.variable)) return null;
  const unit = o.resolution === "daily" ? "days" : "hours";
  const bars = COMPUTE_SETTINGS[o.resolution].eventBars;
  return {
    title: `The event study can’t run: too few quiet ${unit}`,
    message:
      `It needs at least 10 quiet trading ${unit} to learn how ${o.stock} usually moves with ${o.benchmark}. ` +
      `A quiet one has no jump within ${bars} trading ${unit} of it. ` +
      `Here ${lowerFirst(o.variable.text.value)} jumped by ${o.threshold / 100} points or more too often to leave that many. ` +
      "Try a larger jump size, or Raw returns.",
  };
}

/** The same reason, where the adjusted figures would be in a table. */
export const missingPaths = (variable: KalshiVariable, resolution: Resolution) =>
  settingsOf(variable)
    ? `The event study’s beta-adjusted figures are missing because there are too few quiet ${resolution === "daily" ? "days" : "hours"} between jumps.`
    : "Too few intervals fall outside the jump windows to estimate the event study’s beta, so its beta-adjusted paths are missing.";
