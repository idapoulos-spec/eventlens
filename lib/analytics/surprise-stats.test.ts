import { describe, expect, it } from "vitest";
import { mulberry32 } from "./random";
import {
  detectableCorrelation,
  leverages,
  outcomeOf,
  overnightBeta,
  scoreSurpriseStudy,
  shortOf,
  slopeBootstrap,
  SURPRISE,
  verdictFor,
  type SurpriseEvent,
  type SurpriseSeries,
} from "./surprise-stats";
import { slopeTest } from "./track-record-stats";

const normal = (rng: () => number) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/** Brute force for one event per cluster: rebuild y under b = b0 with one weight per event, refit OLS, studentize with HC0. */
function bruteT(x: number[], y: number[], w: Float64Array, b0: number): number {
  const n = x.length;
  const mean = (v: number[]) => v.reduce((a, q) => a + q, 0) / n;
  const a0 = mean(y.map((v, i) => v - b0 * x[i]));
  const star = x.map((xi, i) => a0 + b0 * xi + w[i] * (y[i] - a0 - b0 * xi));
  const xBar = mean(x);
  const yBar = mean(star);
  const xc = x.map((v) => v - xBar);
  const sxx = xc.reduce((a, v) => a + v * v, 0);
  const b = xc.reduce((a, v, i) => a + v * (star[i] - yBar), 0) / sxx;
  const e = star.map((v, i) => v - yBar - b * xc[i]);
  const se = Math.sqrt(xc.reduce((a, v, i) => a + (v * e[i]) ** 2, 0)) / sxx;
  return Math.abs(b - b0) / se;
}

/** Events of one series with heavy-ish noise; `slope` in % per unit of surprise for every stock. */
function events(series: SurpriseSeries, n: number, seed: number, slope: (stock: string) => number = () => 0): SurpriseEvent[] {
  const rng = mulberry32(seed);
  return Array.from({ length: n }, (_, i) => {
    const x = (i % 2 ? 1 : -1) * (1 + rng()) * (series === "cpi" ? 10 : 60);
    const market = normal(rng);
    const returns: Record<string, number> = {};
    for (const s of ["SPY", "TLT", "QQQ", "KRE"]) returns[s] = slope(s) * x + (s === "SPY" ? market : 0.8 * market + 0.6 * normal(rng));
    return { ticker: `${series}-${i}`, series, surprise: x, returns, betas: { QQQ: 1.1, KRE: 1.2 } };
  });
}

describe("the slope's wild bootstrap, one event per cluster", () => {
  it("matches refitting by brute force at several null values", () => {
    const rng = mulberry32(9_289_001);
    const n = 37;
    const x = Array.from({ length: n }, () => 80 * normal(rng));
    const y = x.map((v) => 0.004 * v + normal(rng) * (1 + Math.abs(v) / 80));
    const t = slopeTest(x, y, Array.from({ length: n }, (_, i) => i), n);
    for (let k = 0; k < 20; k++) {
      const w = Float64Array.from({ length: n }, () => [-1.2247, -1, -0.7071, 0.7071, 1, 1.2247][Math.floor(rng() * 6)]);
      for (const b0 of [0, 0.002, -0.01]) expect(t.draw(w, b0)).toBeCloseTo(bruteT(x, y, w, b0), 9);
    }
  });

  it("gives the same p every time, refines it below 0.10, and an interval that leaves out 0 exactly when p < 0.05", () => {
    const rng = mulberry32(9_289_002);
    const x = Array.from({ length: 40 }, () => normal(rng));
    const strong = x.map((v) => -0.8 * v + normal(rng));
    const none = x.map(() => normal(rng));
    const a = slopeBootstrap(x, strong, "test:strong", true);
    expect(slopeBootstrap(x, strong, "test:strong", true)).toMatchObject({ p: a.p, draws: a.draws, ci: a.ci });
    expect(a.draws).toBe(SURPRISE.refinedDraws);
    expect(a.p).toBeLessThan(0.05);
    expect(a.ci![1]).toBeLessThan(0);
    expect(a.ci![0]).toBeLessThan(a.test.estimate);
    const b = slopeBootstrap(x, none, "test:none", true);
    if (b.p >= SURPRISE.refineBelow) expect(b.draws).toBe(SURPRISE.draws);
    expect(b.p >= 0.05).toBe(b.ci![0] <= 0 && b.ci![1] >= 0);
  });
});

describe("the detectable correlation", () => {
  it("reproduces the prereg's table", () => {
    const cell = (n: number, inflation: number) => [0.05, 0.05 / 8].map((a) => detectableCorrelation(n, a, inflation).toFixed(2)).join(" / ");
    expect([25, 30, 37, 42].map((n) => [cell(n, 1), cell(n, 1.5)])).toEqual([
      ["0.52 / 0.63", "0.60 / 0.70"],
      ["0.48 / 0.58", "0.56 / 0.66"],
      ["0.44 / 0.54", "0.51 / 0.61"],
      ["0.41 / 0.51", "0.49 / 0.59"],
    ]);
  });
});

describe("the minimum sample", () => {
  it("needs 25 events, 8 of each sign, and no event with leverage above 0.5", () => {
    const ok = Array.from({ length: 25 }, (_, i) => (i % 2 ? 1 : -1) * (1 + i / 25));
    expect(shortOf(ok)).toEqual([]);
    expect(shortOf(ok.slice(0, 24))).toEqual(["events"]);
    expect(shortOf(ok.map((v, i) => (i < 18 ? Math.abs(v) : -Math.abs(v))))).toEqual(["negative"]);
    const outlier = [...ok.slice(0, 24), 400];
    expect(Math.max(...leverages(outlier))).toBeGreaterThan(0.5);
    expect(shortOf(outlier)).toEqual(["leverage"]);
  });
});

describe("the verdicts", () => {
  it("need the predicted sign, and name a slope that went the other way", () => {
    expect(verdictFor(-1, -0.3, 0.001, 0.008)).toEqual({ verdict: "clear_link", opposite: false });
    expect(verdictFor(-1, -0.3, 0.02, 0.09)).toEqual({ verdict: "some_evidence", opposite: false });
    expect(verdictFor(-1, -0.3, 0.2, 1)).toEqual({ verdict: "no_clear_link", opposite: false });
    expect(verdictFor(-1, 0.3, 0.001, 0.008)).toEqual({ verdict: "no_clear_link", opposite: true });
    expect(verdictFor(1, -0.3, 0.04, 0.3)).toEqual({ verdict: "no_clear_link", opposite: true });
    // Two-sided (jobs and SPY): either sign counts.
    expect(verdictFor(0, 0.3, 0.001, 0.008)).toEqual({ verdict: "clear_link", opposite: false });
    expect(verdictFor(0, -0.3, 0.03, 0.2)).toEqual({ verdict: "some_evidence", opposite: false });
  });
});

describe("the study", () => {
  it("has 8 tests in one family, as pre-registered", () => {
    expect(SURPRISE.tests.map((t) => `${t.id} ${t.predicted}`)).toEqual([
      "cpi:TLT -1",
      "cpi:QQQ -1",
      "cpi:SPY -1",
      "cpi:QQQ-adjusted -1",
      "payrolls:TLT -1",
      "payrolls:KRE 1",
      "payrolls:SPY 0",
      "payrolls:KRE-adjusted 1",
    ]);
  });

  it("adjusts by β̂ × SPY's return, and leaves out (and counts) an event missing an input", () => {
    const [e] = events("cpi", 1, 1);
    const adjusted = SURPRISE.tests.find((t) => t.id === "cpi:QQQ-adjusted")!;
    expect(outcomeOf(adjusted, e)).toBeCloseTo(e.returns.QQQ - 1.1 * e.returns.SPY, 12);
    const list = [...events("cpi", 42, 2), ...events("payrolls", 37, 3)];
    const broken = { ...list[0], returns: { ...list[0].returns, QQQ: NaN } };
    const s = scoreSurpriseStudy([broken, ...list.slice(1)], { intervals: false });
    expect(s.samples.find((x) => x.series === "cpi")).toMatchObject({ events: 41, unscored: 1 });
    expect(s.tests.filter((t) => t.series === "cpi").every((t) => t.n === 41)).toBe(true);
  });

  it("finds a strong link in the predicted direction, and only there", () => {
    const slope = (stock: string) => (stock === "TLT" ? -0.15 : 0);
    const s = scoreSurpriseStudy([...events("cpi", 42, 4, slope), ...events("payrolls", 37, 5)]);
    const tlt = s.tests.find((t) => t.id === "cpi:TLT")!;
    expect(tlt).toMatchObject({ tested: true, verdict: "clear_link", opposite: false, draws: SURPRISE.refinedDraws });
    expect(tlt.ci![1]).toBeLessThan(0);
    expect(tlt.slope).toBeCloseTo(-1.5, 0);
    expect(tlt.leaveOneOut![0]).toBeLessThanOrEqual(tlt.slope!);
    expect(tlt.leaveOneOut![1]).toBeGreaterThanOrEqual(tlt.slope!);
    expect(tlt.meanAfterPositive).toBeLessThan(tlt.meanAfterNegative!);
    expect(tlt.detectable!.clear).toBeGreaterThan(tlt.detectable!.some);
    // Holm over all 8: every adjusted p is at least its own p.
    for (const t of s.tests) expect(t.holm!).toBeGreaterThanOrEqual(t.p!);
    // The same link with TLT rising: against the prediction.
    const wrong = scoreSurpriseStudy([...events("cpi", 42, 4, (st) => -slope(st)), ...events("payrolls", 37, 5)], { intervals: false });
    expect(wrong.tests.find((t) => t.id === "cpi:TLT")).toMatchObject({ verdict: "no_clear_link", opposite: true });
  });

  it("calls a series below the minimum sample \"Not enough events\", and leaves it out of the family", () => {
    const slope = (stock: string) => (stock === "TLT" ? 0.15 : 0);
    const s = scoreSurpriseStudy([...events("cpi", 20, 6), ...events("payrolls", 37, 7, (st) => -slope(st))], { intervals: false });
    expect(s.samples.find((x) => x.series === "cpi")!.short).toContain("events");
    for (const t of s.tests.filter((x) => x.series === "cpi")) expect(t).toMatchObject({ tested: false, verdict: "not_enough", p: null, holm: null, slope: null });
    const tested = s.tests.filter((x) => x.series === "payrolls");
    expect(tested.every((t) => t.tested && t.holm !== null)).toBe(true);
    // The family has 4 tests: the smallest p's Holm value is 4 × it (capped at 1).
    const smallest = tested.reduce((a, t) => (t.p! < a.p! ? t : a));
    expect(smallest.holm).toBeCloseTo(Math.min(1, 4 * smallest.p!), 12);
  });
});

describe("β̂", () => {
  it("is the OLS slope over a full window, and null without one", () => {
    const rng = mulberry32(9_289_003);
    const spy = Array.from({ length: SURPRISE.betaSessions }, () => normal(rng) * 0.5);
    const qqq = spy.map((v) => 0.02 + 1.15 * v + 0.1 * normal(rng));
    expect(overnightBeta(qqq, spy)).toBeCloseTo(1.15, 1);
    expect(overnightBeta(qqq.slice(1), spy.slice(1))).toBeNull();
    expect(overnightBeta(qqq, spy.map(() => 0))).toBeNull();
  });
});
