import { holm } from "./multiple-testing";
import { seededRng } from "./random";
import { tQuantile } from "./t-distribution";
import { slopeTest, type ClusterTest } from "./track-record-stats";
import { drawWeights } from "./wild-bootstrap";

/**
 * Scoring the surprise study (docs/prereg/surprise-study.md): for each of 8 pre-registered tests,
 * the slope of a stock's return from the prior close to the next open on the surprise (the reported
 * number minus Kalshi's expected value at the last valid hour before 8:30 AM), across the events of
 * one series. Fixed before any stock data was loaded.
 *
 * - Each event is its own cluster: events are a month apart, and their windows don't overlap.
 * - The test is a wild bootstrap with the null imposed (restricted residuals), Webb weights (one per
 *   event), and heteroskedasticity-robust studentization: track-record-stats.ts's slopeTest with
 *   one cluster per event. p = (1 + draws at least as extreme) / (1 + valid draws), 999 draws, then
 *   19,999 from a separate stream when p < 0.10. The 95% interval inverts the same test.
 * - p-values are two-sided. A verdict also needs the slope's predicted sign (test 7, jobs and SPY,
 *   has none), so "Some evidence" holds exactly when the 95% interval leaves out 0 on that side.
 * - Holm over every test that has a p-value: a series below the minimum sample has none.
 */

export type SurpriseSeries = "cpi" | "payrolls";

export interface SurpriseTest {
  id: string;
  series: SurpriseSeries;
  stock: string;
  /** The stock's return minus β̂ × SPY's, β̂ from its overnight returns over the 250 sessions before. */
  adjusted: boolean;
  /** The slope's predicted sign: −1, +1, or 0 when either sign counts (two-sided). */
  predicted: -1 | 0 | 1;
}

export const SURPRISE = {
  /** The 8 tests, one Holm family, in the prereg's order. */
  tests: [
    { id: "cpi:TLT", series: "cpi", stock: "TLT", adjusted: false, predicted: -1 },
    { id: "cpi:QQQ", series: "cpi", stock: "QQQ", adjusted: false, predicted: -1 },
    { id: "cpi:SPY", series: "cpi", stock: "SPY", adjusted: false, predicted: -1 },
    { id: "cpi:QQQ-adjusted", series: "cpi", stock: "QQQ", adjusted: true, predicted: -1 },
    { id: "payrolls:TLT", series: "payrolls", stock: "TLT", adjusted: false, predicted: -1 },
    { id: "payrolls:KRE", series: "payrolls", stock: "KRE", adjusted: false, predicted: 1 },
    { id: "payrolls:SPY", series: "payrolls", stock: "SPY", adjusted: false, predicted: 0 },
    { id: "payrolls:KRE-adjusted", series: "payrolls", stock: "KRE", adjusted: true, predicted: 1 },
  ] as const satisfies readonly SurpriseTest[],
  benchmark: "SPY",
  /** The minimum sample, per series: below any of these, its tests are "Not enough events". */
  minEvents: 25,
  minEachSign: 8,
  maxLeverage: 0.5,
  draws: 999,
  refinedDraws: 19_999,
  refineBelow: 0.1,
  /** "Some evidence": unadjusted p below this, with the predicted sign. */
  someP: 0.05,
  /** "Clear link": Holm-adjusted p below this, with the predicted sign. */
  clearHolmP: 0.05,
  /** The detectable effect: found with this probability. */
  power: 0.8,
  /** Sessions in β̂'s window. */
  betaSessions: 250,
  /** Slopes are reported per this much surprise: 0.1 point of CPI (10 bp), 100 thousand jobs. */
  per: { cpi: 10, payrolls: 100 } as Record<SurpriseSeries, number>,
  /** Mean returns after positive and negative surprises are reported only for groups at least this large. */
  minGroup: 8,
} as const;

export type SurpriseVerdict = "not_enough" | "no_clear_link" | "some_evidence" | "clear_link";

export interface SurpriseEvent {
  ticker: string;
  series: SurpriseSeries;
  /** Reported minus expected, in the series' unit (bp for CPI, thousands for jobs). */
  surprise: number;
  /** ln(next open ÷ prior close) × 100, by symbol. Never stored or shown. */
  returns: Readonly<Record<string, number>>;
  /** β̂ of each adjusted stock's overnight returns on the benchmark's, by symbol. */
  betas: Readonly<Record<string, number>>;
}

/** The outcome a test regresses: the return, or the return minus β̂ × the benchmark's. NaN when an input is missing. */
export function outcomeOf(test: SurpriseTest, e: SurpriseEvent): number {
  const r = e.returns[test.stock];
  if (!test.adjusted) return r ?? NaN;
  const b = e.betas[test.stock];
  const m = e.returns[SURPRISE.benchmark];
  return r === undefined || b === undefined || m === undefined ? NaN : r - b * m;
}

/** Each event's leverage in a regression on x with an intercept: 1/n + (x − x̄)² / Σ(x − x̄)². */
export function leverages(x: readonly number[]): number[] {
  const n = x.length;
  const mean = x.reduce((a, v) => a + v, 0) / n;
  const sxx = x.reduce((a, v) => a + (v - mean) ** 2, 0);
  return x.map((v) => 1 / n + (sxx > 0 ? (v - mean) ** 2 / sxx : Infinity));
}

export type ShortReason = "events" | "positive" | "negative" | "leverage";

/** Which minimum-sample rules a series' surprises fail, if any. */
export function shortOf(x: readonly number[]): ShortReason[] {
  const short: ShortReason[] = [];
  if (x.length < SURPRISE.minEvents) short.push("events");
  if (x.filter((v) => v > 0).length < SURPRISE.minEachSign) short.push("positive");
  if (x.filter((v) => v < 0).length < SURPRISE.minEachSign) short.push("negative");
  if (x.length < 2 || Math.max(...leverages(x)) > SURPRISE.maxLeverage) short.push("leverage");
  return short;
}

// ---- The bootstrap (as track-record-stats.ts's, with this study's own streams) ----

/** The share of draws at least as extreme as the data at θ₀, counting the data itself. */
function pAt(test: ClusterTest, weights: Float64Array[], theta0: number): number {
  const observed = test.observed(theta0);
  let exceed = 0;
  let valid = 0;
  for (const w of weights) {
    const t = test.draw(w, theta0);
    if (!Number.isFinite(t)) continue;
    valid++;
    // A hair of tolerance, so a draw that reproduces the data counts as at least as extreme.
    if (t >= observed * (1 - 1e-12)) exceed++;
  }
  return (1 + exceed) / (1 + valid);
}

/** Where p falls to 0.05 on one side of the estimate (bisection), or null if it never does. */
function bound(test: ClusterTest, weights: Float64Array[], side: 1 | -1): number | null {
  const se = test.se > 0 ? test.se : 1e-9;
  let inside = test.estimate;
  let outside = test.estimate + side * 2 * se;
  for (let k = 0; pAt(test, weights, outside) > 0.05; k++) {
    if (k === 30) return null;
    inside = outside;
    outside = test.estimate + side * 2 ** (k + 2) * se;
  }
  for (let k = 0; k < 50 && Math.abs(outside - inside) > 1e-7 * se; k++) {
    const mid = (inside + outside) / 2;
    if (pAt(test, weights, mid) > 0.05) inside = mid;
    else outside = mid;
  }
  return (inside + outside) / 2;
}

const weightsCache = new Map<string, Float64Array[]>();

/** Webb weights per event, from a stream named for the test, sample size, and draws, so every run gives the same p. */
function weightsFor(label: string, events: number, draws: number): Float64Array[] {
  const key = `${label}:${events}:${draws}`;
  let w = weightsCache.get(key);
  if (!w) {
    w = drawWeights(events, draws, seededRng(`surprise:${key}`));
    if (weightsCache.size > 64) weightsCache.clear();
    weightsCache.set(key, w);
  }
  return w;
}

export interface SlopeResult {
  p: number;
  draws: number;
  /** 95% interval for the slope, in % per unit of surprise, when asked for and found. */
  ci: [number, number] | null;
}

/** The slope's bootstrap p-value (two-sided) and 95% interval. */
export function slopeBootstrap(x: readonly number[], y: readonly number[], label: string, intervals: boolean): SlopeResult & { test: ClusterTest } {
  const n = x.length;
  const g = Array.from({ length: n }, (_, i) => i);
  const test = slopeTest([...x], [...y], g, n);
  let draws: number = SURPRISE.draws;
  let weights = weightsFor(label, n, draws);
  let p = pAt(test, weights, 0);
  if (p < SURPRISE.refineBelow) {
    draws = SURPRISE.refinedDraws;
    weights = weightsFor(`${label}:refined`, n, draws);
    p = pAt(test, weights, 0);
  }
  let ci: [number, number] | null = null;
  if (intervals) {
    const lo = bound(test, weights, -1);
    const hi = bound(test, weights, 1);
    ci = lo !== null && hi !== null ? [lo, hi] : null;
  }
  return { p, draws, ci, test };
}

// ---- Detectable effects ----

/**
 * The smallest correlation between surprise and return detected with SURPRISE.power at a two-sided
 * level `alpha`, with `n` events and `inflation` times the variance of the slope under
 * homoskedastic normal returns. It's also the slope in return-sd per surprise-sd.
 */
export function detectableCorrelation(n: number, alpha: number, inflation = 1): number {
  const df = n - 2;
  const k = ((tQuantile(1 - alpha / 2, df)! + tQuantile(SURPRISE.power, df)!) / Math.sqrt(df)) * Math.sqrt(inflation);
  return k / Math.sqrt(1 + k * k);
}

// ---- The study ----

export interface TestScore extends SurpriseTest {
  /** Events with every input this test needs. */
  n: number;
  tested: boolean;
  /** The OLS slope, in % per SURPRISE.per of surprise, and its 95% interval. */
  slope: number | null;
  ci: [number, number] | null;
  /** The correlation between surprise and outcome. */
  rho: number | null;
  /** Two-sided p, its Holm-adjusted value over the family, and the draws it used. */
  p: number | null;
  holm: number | null;
  draws: number | null;
  /** The slope (per SURPRISE.per) found with 80% power at "Some evidence" and, worst case for Holm, at "Clear link". */
  detectable: { some: number; clear: number } | null;
  /** The smallest and largest slope with one event left out (per SURPRISE.per). */
  leaveOneOut: [number, number] | null;
  /** The mean outcome (%) after positive and after negative surprises, when each group has at least SURPRISE.minGroup events. */
  meanAfterPositive: number | null;
  meanAfterNegative: number | null;
  verdict: SurpriseVerdict;
  /** The slope went against the prediction with p < 0.05. */
  opposite: boolean;
}

export interface SeriesSample {
  series: SurpriseSeries;
  events: number;
  /** Events that couldn't be scored (a missing input): counted, left out of everything. */
  unscored: number;
  positive: number;
  negative: number;
  maxLeverage: number;
  short: ShortReason[];
}

export interface SurpriseScore {
  samples: SeriesSample[];
  tests: TestScore[];
}

const ols = (x: readonly number[], y: readonly number[]) => {
  const n = x.length;
  const mx = x.reduce((a, v) => a + v, 0) / n;
  const my = y.reduce((a, v) => a + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return { slope: sxy / sxx, rho: sxy / Math.sqrt(sxx * syy) };
};

const mean = (v: number[]) => (v.length ? v.reduce((a, x) => a + x, 0) / v.length : NaN);

/**
 * The study from scored events. `intervals: false` skips what no verdict needs (the 95% intervals
 * and the leave-one-out range), for the simulations.
 */
export function scoreSurpriseStudy(events: readonly SurpriseEvent[], { intervals = true }: { intervals?: boolean } = {}): SurpriseScore {
  const series = [...new Set(SURPRISE.tests.map((t) => t.series))];
  // An event counts for its series only with every outcome its series' tests need.
  const usable = new Map(
    series.map((s) => {
      const tests = SURPRISE.tests.filter((t) => t.series === s);
      const all = events.filter((e) => e.series === s);
      return [s, { all, ok: all.filter((e) => Number.isFinite(e.surprise) && tests.every((t) => Number.isFinite(outcomeOf(t, e)))) }] as const;
    }),
  );
  const samples: SeriesSample[] = series.map((s) => {
    const { all, ok } = usable.get(s)!;
    const x = ok.map((e) => e.surprise);
    return {
      series: s,
      events: ok.length,
      unscored: all.length - ok.length,
      positive: x.filter((v) => v > 0).length,
      negative: x.filter((v) => v < 0).length,
      maxLeverage: x.length >= 2 ? Math.max(...leverages(x)) : Infinity,
      short: shortOf(x),
    };
  });

  // Each tested slope's HC1 standard error per SURPRISE.per, for the detectable slope once the family's size is known.
  const ses = new Map<string, number>();
  const tests: TestScore[] = SURPRISE.tests.map((t) => {
    const ok = usable.get(t.series)!.ok;
    const sample = samples.find((s) => s.series === t.series)!;
    const per = SURPRISE.per[t.series];
    const base: TestScore = {
      ...t,
      n: ok.length,
      tested: sample.short.length === 0,
      slope: null,
      ci: null,
      rho: null,
      p: null,
      holm: null,
      draws: null,
      detectable: null,
      leaveOneOut: null,
      meanAfterPositive: null,
      meanAfterNegative: null,
      verdict: "not_enough",
      opposite: false,
    };
    if (!base.tested) return base;
    const x = ok.map((e) => e.surprise);
    const y = ok.map((e) => outcomeOf(t, e));
    const n = x.length;
    const { slope, rho } = ols(x, y);
    const boot = slopeBootstrap(x, y, t.id, intervals);
    // HC1's small-sample factor for the detectable slope (the bootstrap doesn't need it).
    ses.set(t.id, boot.test.se * Math.sqrt(n / (n - 2)) * per);
    let leaveOneOut: [number, number] | null = null;
    if (intervals) {
      const slopes = x.map((_, i) => ols(x.filter((__, j) => j !== i), y.filter((__, j) => j !== i)).slope * per);
      leaveOneOut = [Math.min(...slopes), Math.max(...slopes)];
    }
    const group = (keep: (v: number) => boolean) => {
      const ys = y.filter((_, i) => keep(x[i]));
      return ys.length >= SURPRISE.minGroup ? mean(ys) : null;
    };
    return {
      ...base,
      slope: slope * per,
      ci: boot.ci && [boot.ci[0] * per, boot.ci[1] * per],
      rho,
      p: boot.p,
      draws: boot.draws,
      leaveOneOut,
      meanAfterPositive: group((v) => v > 0),
      meanAfterNegative: group((v) => v < 0),
    };
  });

  const adjusted = holm(tests.map((t) => t.p));
  const family = tests.filter((t) => t.p !== null).length;
  for (const [i, t] of tests.entries()) {
    if (!t.tested) continue;
    t.holm = adjusted[i];
    // Holm's worst case: the smallest p must be under clearHolmP / (tests in the family).
    const level = (alpha: number) => (tQuantile(1 - alpha / 2, t.n - 2)! + tQuantile(SURPRISE.power, t.n - 2)!) * ses.get(t.id)!;
    t.detectable = { some: level(SURPRISE.someP), clear: level(SURPRISE.clearHolmP / family) };
    Object.assign(t, verdictFor(t.predicted, t.slope!, t.p!, t.holm!));
  }
  return { samples, tests };
}

/**
 * A tested slope's verdict: "Clear link" with Holm p < 0.05, "Some evidence" with p < 0.05, both
 * only in the predicted direction (either, for a two-sided test); otherwise "No clear link", noting
 * when the slope went the other way with p < 0.05.
 */
export function verdictFor(predicted: -1 | 0 | 1, slope: number, p: number, holmP: number): { verdict: Exclude<SurpriseVerdict, "not_enough">; opposite: boolean } {
  const sign = Math.sign(slope);
  const right = predicted === 0 || sign === predicted;
  return {
    verdict: right && holmP < SURPRISE.clearHolmP ? "clear_link" : right && p < SURPRISE.someP ? "some_evidence" : "no_clear_link",
    opposite: predicted !== 0 && sign === -predicted && p < SURPRISE.someP,
  };
}

/**
 * β̂: the OLS slope (with an intercept) of a stock's overnight log returns on the benchmark's, over
 * the window the caller passes (the SURPRISE.betaSessions sessions ending at the event's prior close).
 * Null without a full window or with a benchmark that never moved.
 */
export function overnightBeta(stock: readonly number[], benchmark: readonly number[]): number | null {
  if (stock.length !== benchmark.length || stock.length < SURPRISE.betaSessions) return null;
  const { slope } = ols(benchmark, stock);
  return Number.isFinite(slope) ? slope : null;
}
