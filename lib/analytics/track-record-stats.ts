import { holm } from "./multiple-testing";
import { seededRng } from "./random";
import { tQuantile } from "./t-distribution";
import { drawWeights } from "./wild-bootstrap";

/**
 * Scoring the experimental signal's track record (docs/prereg/signal-track-record.md): each
 * onset's lean against the sign of the stock's market-adjusted return after it, at 1 and 5
 * trading sessions, clustered by Fed meeting. Fixed before any real data was replayed.
 *
 * Two comparisons per horizon:
 * - (a) A random lean with the same mix of Buy and Sell, at the same moments. With d = ±1 the
 *   lean and s = ±1 the outcome's sign (a zero return counts as wrong), the hit rate is
 *   (1 + mean(d·s))/2 and the random lean's is (1 + d̄·s̄)/2, so the edge between them is
 *   cov(d, s)/2: the slope of s on d, times var(d)/2. It's tested with a wild cluster bootstrap
 *   by meeting, with the null imposed and Webb weights (a meeting-level sign flip).
 * - (b) Always Hold, whose return is 0: the mean of d × the adjusted return, tested the same way.
 * Both studentize with cluster-robust errors and use SCORING.draws draws, then SCORING.refinedDraws
 * when p < SCORING.refineBelow. The 95% intervals invert the same tests.
 */

export const SCORING = {
  /** The minimum sample: below any of these, the verdict is "Not enough history yet". */
  minOnsets: 30,
  minOnsetHours: 15,
  minMeetings: 8,
  minEachWay: 5,
  draws: 999,
  refinedDraws: 19_999,
  refineBelow: 0.1,
  /** "Some evidence": the hit rate above chance at either horizon at this unadjusted p. */
  someP: 0.05,
  /** "Holds up so far": above chance at this Holm-adjusted p (over the two horizons) … */
  holdsUpHolmP: 0.01,
  /** … with the mean adjusted return in the lean's direction above 0 at this p (its 95% interval above 0). */
  meanP: 0.05,
  /** The detectable edge: the edge found with this probability. */
  power: 0.8,
} as const;

export type Verdict = "not_enough" | "no_evidence" | "some_evidence" | "holds_up";

export interface ScoredOnset {
  /** The front meeting's event: the cluster. */
  meeting: string;
  /** The Kalshi-side moment (the event and the hour): onsets in several stocks at once share it. */
  hour: string;
  ticker: string;
  direction: 1 | -1;
  /** The market-adjusted return at each horizon (SCORING's order: 1, then 5 sessions), or null if it couldn't be measured. Never stored or shown. */
  returns: readonly (number | null)[];
}

// ---- The wild cluster bootstrap, from cluster sums ----

/** One test's statistics, as functions of the null value, from per-cluster sums. */
export interface ClusterTest {
  /** The estimate on the test's scale. */
  estimate: number;
  /** |t| of the data at θ₀. */
  observed(theta0: number): number;
  /** |t| of a draw at θ₀ (NaN when its variance is 0). */
  draw(w: Float64Array, theta0: number): number;
  /** The cluster-robust standard error (no small-sample factor: it cancels in the bootstrap). */
  se: number;
}

/** The slope b of s on d with a mean, clusters g: the edge is b·Sxx/(2n). Exported for its brute-force test. */
export function slopeTest(d: number[], s: number[], g: number[], clusters: number): ClusterTest & { sxx: number; n: number } {
  const n = d.length;
  const dBar = d.reduce((a, v) => a + v, 0) / n;
  const sBar = s.reduce((a, v) => a + v, 0) / n;
  const A = new Float64Array(clusters);
  const B = new Float64Array(clusters);
  const C = new Float64Array(clusters);
  const D = new Float64Array(clusters);
  for (let i = 0; i < n; i++) {
    const x = d[i] - dBar;
    const sc = s[i] - sBar;
    A[g[i]] += x * sc;
    B[g[i]] += x * x;
    C[g[i]] += sc;
    D[g[i]] += x;
  }
  const sxx = B.reduce((a, v) => a + v, 0);
  const b = A.reduce((a, v) => a + v, 0) / sxx;
  let v = 0;
  for (let k = 0; k < clusters; k++) v += (A[k] - b * B[k]) ** 2;
  const se = Math.sqrt(v) / sxx;
  return {
    estimate: b,
    sxx,
    n,
    se,
    observed: (b0) => Math.abs(b - b0) / se,
    draw: (w, b0) => {
      let num = 0;
      let m = 0;
      for (let k = 0; k < clusters; k++) {
        num += w[k] * (A[k] - b0 * B[k]);
        m += w[k] * (C[k] - b0 * D[k]);
      }
      m /= n;
      const shift = num / sxx;
      let vv = 0;
      for (let k = 0; k < clusters; k++) vv += (w[k] * (A[k] - b0 * B[k]) - m * D[k] - shift * B[k]) ** 2;
      return vv > 0 ? Math.abs(shift) / (Math.sqrt(vv) / sxx) : NaN;
    },
  };
}

/** The mean of y, clusters g. Exported for its brute-force test. */
export function meanTest(y: number[], g: number[], clusters: number): ClusterTest {
  const n = y.length;
  const Y = new Float64Array(clusters);
  const N = new Float64Array(clusters);
  for (let i = 0; i < n; i++) {
    Y[g[i]] += y[i];
    N[g[i]] += 1;
  }
  const mean = Y.reduce((a, v) => a + v, 0) / n;
  let v = 0;
  for (let k = 0; k < clusters; k++) v += (Y[k] - N[k] * mean) ** 2;
  const se = Math.sqrt(v) / n;
  return {
    estimate: mean,
    se,
    observed: (m0) => Math.abs(mean - m0) / se,
    draw: (w, m0) => {
      let shift = 0;
      for (let k = 0; k < clusters; k++) shift += w[k] * (Y[k] - N[k] * m0);
      shift /= n;
      let vv = 0;
      for (let k = 0; k < clusters; k++) vv += (w[k] * (Y[k] - N[k] * m0) - N[k] * shift) ** 2;
      return vv > 0 ? Math.abs(shift) / (Math.sqrt(vv) / n) : NaN;
    },
  };
}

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

/** Webb weights per meeting, from a stream named for the test and draw count, so every run gives the same p. */
function weightsFor(label: string, clusters: number, draws: number): Float64Array[] {
  const key = `${label}:${clusters}:${draws}`;
  let w = weightsCache.get(key);
  if (!w) {
    w = drawWeights(clusters, draws, seededRng(`track-record:${key}`));
    if (weightsCache.size > 64) weightsCache.clear();
    weightsCache.set(key, w);
  }
  return w;
}

export interface BootstrapResult {
  p: number;
  /** The draws the p-value used: SCORING.draws, or SCORING.refinedDraws when p fell below SCORING.refineBelow. */
  draws: number;
  /** 95% interval on the test's own scale, when asked for and found. */
  ci: [number, number] | null;
}

function bootstrap(test: ClusterTest, label: string, clusters: number, intervals: boolean): BootstrapResult {
  let draws: number = SCORING.draws;
  let weights = weightsFor(label, clusters, draws);
  let p = pAt(test, weights, 0);
  if (p < SCORING.refineBelow) {
    draws = SCORING.refinedDraws;
    weights = weightsFor(`${label}:refined`, clusters, draws);
    p = pAt(test, weights, 0);
  }
  let ci: [number, number] | null = null;
  if (intervals) {
    const lo = bound(test, weights, -1);
    const hi = bound(test, weights, 1);
    ci = lo !== null && hi !== null ? [lo, hi] : null;
  }
  return { p, draws, ci };
}

// ---- The track record ----

export interface HorizonScore {
  /** Trading sessions. */
  horizon: number;
  /** Scored onsets and how many were right. */
  n: number;
  hits: number;
  hitRate: number;
  /** Below the minimum sample, nothing past this point is computed. */
  tested: boolean;
  /** The random lean's hit rate with the same mix of Buy and Sell, and the edge over it (hitRate − chance). */
  chance: number | null;
  edge: number | null;
  /** The edge's p-value against 0 (two-sided), its Holm-adjusted p over the two horizons, and its draws. */
  p: number | null;
  holm: number | null;
  draws: number | null;
  /** 95% interval for the hit rate: chance plus the edge's interval, so it excludes chance exactly when p < 0.05. */
  hitRateCi: [number, number] | null;
  /** The mean adjusted return in the lean's direction (log return), its p against 0 (always Hold), draws, and 95% interval. */
  meanReturn: number | null;
  meanP: number | null;
  meanDraws: number | null;
  meanCi: [number, number] | null;
  /** The smallest edge (hit-rate points) found with 80% power at "Some evidence" (5%) and "Holds up so far" (Holm 1%). */
  detectable: { some: number; holdsUp: number } | null;
}

export interface TrackRecordScore {
  verdict: Verdict;
  /** Onsets scored at every horizon; those that couldn't be are left out of everything and counted. */
  onsets: number;
  unscored: number;
  onsetHours: number;
  meetings: number;
  buys: number;
  sells: number;
  /** Which minimum-sample rules failed, if any. */
  short: ("onsets" | "onset_hours" | "meetings" | "each_way")[];
  horizons: HorizonScore[];
  /** Horizons where the hit rate was below chance with p < 0.05: the verdict's wording says so. */
  worseAt: number[];
}

/** 1, or −1 for a negative return; a zero return counts as wrong, so its sign is the opposite of the lean. */
const signOf = (r: number, d: number) => (r > 0 ? 1 : r < 0 ? -1 : -d);

/**
 * The track record from scored onsets. `intervals: false` skips the 95% intervals, which nothing
 * in the verdict needs (simulations).
 */
export function scoreTrackRecord(all: readonly ScoredOnset[], horizons: readonly number[], { intervals = true }: { intervals?: boolean } = {}): TrackRecordScore {
  const onsets = all.filter((o) => o.returns.length === horizons.length && o.returns.every((r) => r !== null && Number.isFinite(r)));
  const meetings = [...new Set(onsets.map((o) => o.meeting))];
  const g = onsets.map((o) => meetings.indexOf(o.meeting));
  const buys = onsets.filter((o) => o.direction === 1).length;
  const sells = onsets.length - buys;
  const onsetHours = new Set(onsets.map((o) => o.hour)).size;
  const short: TrackRecordScore["short"] = [];
  if (onsets.length < SCORING.minOnsets) short.push("onsets");
  if (onsetHours < SCORING.minOnsetHours) short.push("onset_hours");
  if (meetings.length < SCORING.minMeetings) short.push("meetings");
  if (Math.min(buys, sells) < SCORING.minEachWay) short.push("each_way");
  const tested = short.length === 0;

  const d = onsets.map((o) => o.direction);
  const scores: HorizonScore[] = horizons.map((horizon, h) => {
    const s = onsets.map((o, i) => signOf(o.returns[h]!, d[i]));
    const hits = s.filter((v, i) => v === d[i]).length;
    const base: HorizonScore = {
      horizon,
      n: onsets.length,
      hits,
      hitRate: onsets.length ? hits / onsets.length : 0,
      tested,
      chance: null,
      edge: null,
      p: null,
      holm: null,
      draws: null,
      hitRateCi: null,
      meanReturn: null,
      meanP: null,
      meanDraws: null,
      meanCi: null,
      detectable: null,
    };
    if (!tested) return base;
    const n = onsets.length;
    const dBar = d.reduce((a, v) => a + v, 0) / n;
    const sBar = s.reduce((a, v) => a + v, 0) / n;
    const chance = (1 + dBar * sBar) / 2;
    const slope = slopeTest(d, s, g, meetings.length);
    const toEdge = slope.sxx / (2 * n);
    const edge = slope.estimate * toEdge;
    const edgeTest = bootstrap(slope, `edge:h${horizon}`, meetings.length, intervals);
    const y = onsets.map((o, i) => d[i] * o.returns[h]!);
    const mean = meanTest(y, g, meetings.length);
    const meanBoot = bootstrap(mean, `mean:h${horizon}`, meetings.length, intervals);
    // CR1's small-sample factor, for the detectable size (the bootstrap doesn't need it).
    const G = meetings.length;
    const se = slope.se * Math.sqrt((G / (G - 1)) * ((n - 1) / (n - 2))) * toEdge;
    const power = tQuantile(SCORING.power, G - 1)!;
    return {
      ...base,
      chance,
      edge,
      p: edgeTest.p,
      draws: edgeTest.draws,
      hitRateCi: edgeTest.ci && [chance + edgeTest.ci[0] * toEdge, chance + edgeTest.ci[1] * toEdge],
      meanReturn: mean.estimate,
      meanP: meanBoot.p,
      meanDraws: meanBoot.draws,
      meanCi: meanBoot.ci,
      detectable: {
        some: (tQuantile(1 - SCORING.someP / 2, G - 1)! + power) * se,
        // Holm over two horizons at 1%: the smaller p must be under 0.5%.
        holdsUp: (tQuantile(1 - SCORING.holdsUpHolmP / (2 * horizons.length), G - 1)! + power) * se,
      },
    };
  });

  if (!tested) return { verdict: "not_enough", onsets: onsets.length, unscored: all.length - onsets.length, onsetHours, meetings: meetings.length, buys, sells, short, horizons: scores, worseAt: [] };

  const adjusted = holm(scores.map((s) => s.p));
  scores.forEach((s, i) => (s.holm = adjusted[i]));
  const above = (s: HorizonScore) => s.edge! > 0;
  const holdsUp = scores.some((s) => above(s) && s.holm! < SCORING.holdsUpHolmP && s.meanReturn! > 0 && s.meanP! < SCORING.meanP);
  const some = scores.some((s) => above(s) && s.p! < SCORING.someP);
  return {
    verdict: holdsUp ? "holds_up" : some ? "some_evidence" : "no_evidence",
    onsets: onsets.length,
    unscored: all.length - onsets.length,
    onsetHours,
    meetings: meetings.length,
    buys,
    sells,
    short,
    horizons: scores,
    worseAt: scores.filter((s) => s.edge! < 0 && s.p! < SCORING.someP).map((s) => s.horizon),
  };
}
