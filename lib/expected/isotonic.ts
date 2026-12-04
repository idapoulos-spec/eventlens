// Isotonic regression (pool-adjacent-violators) for a ladder whose chances are out of order: the
// closest non-increasing chances, by weighted least squares. Pure.

import { LOOKBACK_MS, STALE_MAX, type Outcome } from "./engine";

/**
 * The non-increasing sequence closest to `p`. With equal weights, pooling keeps the sum, so on evenly
 * spaced strikes the expected value doesn't change: only unequal weights repair it.
 */
export function nonIncreasing(p: number[], weights: number[] = p.map(() => 1)): number[] {
  const blocks: { mean: number; weight: number; n: number }[] = [];
  p.forEach((value, i) => {
    let block = { mean: value, weight: weights[i], n: 1 };
    while (blocks.length > 0 && blocks[blocks.length - 1].mean < block.mean) {
      const last = blocks.pop()!;
      const weight = last.weight + block.weight;
      block = { mean: (last.mean * last.weight + block.mean * block.weight) / weight, weight, n: last.n + block.n };
    }
    blocks.push(block);
  });
  return blocks.flatMap((b) => Array<number>(b.n).fill(b.mean));
}

/** A one-cent spread is as tight as a quote gets. */
const MIN_WIDTH = 0.01;

/**
 * How wide a strike's quote is at t, in dollars: the spread, or without a bid (or ask) all the way to
 * 0 (or $1). A strike without a usable quote counts as 0 or 1 to within 5¢ (engine.ts's rule 4).
 */
export function quoteWidth(outcome: Outcome, t: number): number {
  let i = outcome.ends.length - 1;
  while (i >= 0 && outcome.ends[i] > t) i--;
  const e = i >= 0 && outcome.ends[i] > t - LOOKBACK_MS ? outcome.estimates[i] : null;
  if (!e || e.p === null) return STALE_MAX;
  const c = outcome.history.candles.find((x) => x.endTs === outcome.ends[i])!;
  const width = e.rule === 1 ? c.ask! - c.bid! : e.rule === 2 ? c.ask! : 1 - c.bid!;
  return Math.max(width, MIN_WIDTH);
}

/** Every strike counts the same. */
export const plainRepair = (p: number[]) => nonIncreasing(p);
/** Tighter quotes count more: each weighs 1 / its width. */
export const weightedRepair = (p: number[], open: Outcome[], t: number) => nonIncreasing(p, open.map((o) => 1 / quoteWidth(o, t)));
