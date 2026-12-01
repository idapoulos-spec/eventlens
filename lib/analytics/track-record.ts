import type { ChangePoint } from "./changes";
import { COMPUTE_SETTINGS } from "./panel";
import type { ResearchRow, Resolution } from "./research";
import { pendingSlots, SIGNAL } from "./signal";

/**
 * The experimental signal's track record: a walk-forward replay of past Fed decisions with the
 * signal frozen as v0.17.0 shipped it (signal.ts and everything it reads are only called, never
 * changed). Everything here was fixed in docs/prereg/signal-track-record.md before any real data
 * was replayed. This file holds the replay's settings and its pure parts.
 */

/** The replay's settings: the page's defaults for a Fed decision event. */
export const TRACK_RECORD = {
  /** The page's default window (days) and resolution. */
  windowDays: 90,
  resolution: "hourly" as Resolution,
  /** An event's expected value (bp): its scale and the page's default hourly jump size. */
  scale: 1,
  threshold: 0.5,
  /** The decision is made this long after the window's last row: the earliest the page could show it (topOfHourCloses' settle time). */
  asOfDelayMs: 5 * 60 * 1000,
} as const;

/**
 * A recent move is compared with the jump size as shown (SIGNAL.moveDigits decimals), so a sum
 * this much below it can still round up to it; the 1e-9 covers floating-point error in the sum.
 */
export const ROUNDING_SLACK = 0.5 * 10 ** -SIGNAL.moveDigits + 1e-9;

/**
 * Every slot a Kalshi-first lead of 1…maxLag could count as pending at the window's end: the
 * union of signal.ts's pendingSlots over every lag the lead-lag family tests.
 */
export function leanSlots(end: Pick<ResearchRow, "t" | "step">, resolution: Resolution): Set<number> {
  const slots = new Set<number>();
  for (let lag = 1; lag <= COMPUTE_SETTINGS[resolution].maxLag; lag++) for (const s of pendingSlots(end, lag, resolution)) slots.add(s);
  return slots;
}

/**
 * Whether the frozen signal could lean at the window's end. A lean needs its lead's recent move,
 * as shown, to reach the jump size (rules S8 and S9); that move sums some of the changes in
 * leanSlots (the market-adjusted ones, a subset of the raw changes), so its size is at most the
 * sum of their absolute values. When that sum can't round up to the jump size, the signal holds
 * whatever the stock did, and the replay needn't compute it. Uses Kalshi's changes only.
 */
export function mayLean(changes: readonly Pick<ChangePoint, "step" | "kalshiChange">[], end: Pick<ResearchRow, "t" | "step">, resolution: Resolution, threshold: number): boolean {
  const slots = leanSlots(end, resolution);
  let total = 0;
  for (const c of changes) if (slots.has(c.step)) total += Math.abs(c.kalshiChange);
  return total >= threshold - ROUNDING_SLACK;
}
