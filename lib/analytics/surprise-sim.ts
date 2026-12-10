import { mulberry32, type Rng } from "./random";
import { rateSummary } from "./scan-sim";
import { leverages, overnightBeta, SURPRISE, type SurpriseEvent, type SurpriseScore, type SurpriseSeries } from "./surprise-stats";

// Simulated worlds for the surprise study's null simulations (surprise-null.sim.test.ts), as
// docs/prereg/surprise-study.md sets them: a daily calendar of overnight returns for SPY, TLT, QQQ
// and KRE, with each series' release mornings on it. β̂ is estimated in rolling 250-session windows
// exactly as the real run does, from simulated overnight returns.

/**
 * The real design: each event's surprise (reported − Kalshi's E at the last valid hour before 8:30
 * AM), in the series' unit, events in order. From scripts/surprise-inventory.ts at a065dbf on
 * 2026-12-10: Kalshi data and the numbers BLS reported only, before any stock data was loaded.
 */
export const REAL_DESIGN: Record<SurpriseSeries, readonly number[]> = {
  cpi: [
    10.85, -2.35, 19.55, 21.85, -32.4, 23.55, 11.35, -29, -20, 1.05, 3.75, -12.5, -1.05, 5.65, 10.75, -7.4, -11.6, -14.55, 2.4, 3.3, 10.35, 0.7, 2.55, 18.3,
    -10.55, -17.15, -6.9, -7.6, 5.75, -5.8, 7.7, -7.45, -2.2, -4.75, 4.5, 0, 0.25, 0.05, -26.25, 4.4, 2.6, 11.85,
  ],
  payrolls: [
    6.5, 55.5, 114.5, 178.5, 38.9125, 160.75, 49.7575, 91.1875, -47.6, 99.0625, 12.11, -56.32, -13.125, 106.445, -123.185, -9, 70.6925, -77.14, 18.625, 91.375,
    60.375, 3.5, 53.75, -51.4375, -54.3125, -26.4125, 87.6, -150.4125, 110.925, 54, 86.35, -61.875, -93.475, 122.875, -50.3875, 93.725, -106.9625,
  ],
};

export const SURPRISE_SIM = {
  /** Sessions before the first release, so its β̂ has a full window. */
  warmup: SURPRISE.betaSessions,
  /** Sessions between one series' releases (about a month). */
  spacing: 21,
  /** Where each series' releases fall within its month: CPI mid-month, jobs at its start. */
  offset: { cpi: 8, payrolls: 1 } as Record<SurpriseSeries, number>,
  /** Overnight sd (%) on an ordinary session. */
  spy: 0.5,
  /** Each stock's link to SPY on every session, and its own overnight sd (%). */
  qqq: { beta: 1.15, own: 0.35 },
  kre: { beta: 1.2, own: 0.7 },
  /** TLT's link to SPY flips from −0.3 to +0.3 halfway through the calendar, as stock-bond correlation did in 2022. */
  tlt: { beta: [-0.3, 0.3], own: 0.4 },
  /** Release mornings are noisier: every sd is multiplied by 1.5 × √((1 + z²) / 2), z the standardized surprise. */
  releaseScale: 1.5,
} as const;

const normal = (rng: Rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/** Student t with 4 degrees of freedom, scaled to unit variance. */
function heavy(rng: Rng): number {
  let chi = 0;
  for (let i = 0; i < 4; i++) chi += normal(rng) ** 2;
  return normal(rng) / Math.sqrt(chi / 4) / Math.SQRT2;
}

/** Student t with 3 degrees of freedom (unscaled): surprises for the minimum-sample design, with a high-leverage event now and then. */
function t3(rng: Rng): number {
  let chi = 0;
  for (let i = 0; i < 3; i++) chi += normal(rng) ** 2;
  return normal(rng) / Math.sqrt(chi / 3);
}

/**
 * True links on release mornings, each the correlation it gives with the surprise (about: the noise
 * is heavy-tailed and heteroskedastic). SPY's link carries over to QQQ and KRE through their β, so
 * their adjusted outcomes stay null unless `qqqAdjusted` or `kreAdjusted` is set.
 */
export interface Links {
  cpiTLT?: number;
  cpiSPY?: number;
  qqqAdjusted?: number;
  payrollsTLT?: number;
  payrollsSPY?: number;
  kreAdjusted?: number;
}

/** The shift that gives correlation ρ with a unit-variance z against noise of variance `noise`: ρ·√(noise / (1 − ρ²)). */
const shiftFor = (rho: number, noiseSd: number) => rho * Math.sqrt(noiseSd ** 2 / (1 - rho ** 2));

/**
 * One world: every session's overnight returns, the release mornings of both series at their
 * surprises, and each event as the real run would score it (its return, and β̂ from the 250
 * sessions before its own).
 */
export function simEvents(design: Record<SurpriseSeries, readonly number[]>, seed: number, links: Links = {}): SurpriseEvent[] {
  const rng = mulberry32(seed);
  const S = SURPRISE_SIM;
  const months = Math.max(design.cpi.length, design.payrolls.length);
  const sessions = S.warmup + S.spacing * months + S.spacing;
  const release = new Map<number, { series: SurpriseSeries; i: number; z: number }>();
  for (const series of ["cpi", "payrolls"] as const) {
    const x = design[series];
    const m = x.reduce((a, v) => a + v, 0) / x.length;
    const sd = Math.sqrt(x.reduce((a, v) => a + (v - m) ** 2, 0) / (x.length - 1));
    x.forEach((v, i) => release.set(S.warmup + S.spacing * i + S.offset[series], { series, i, z: v / sd }));
  }
  const spy = new Float64Array(sessions);
  const qqq = new Float64Array(sessions);
  const kre = new Float64Array(sessions);
  const tlt = new Float64Array(sessions);
  const events: SurpriseEvent[] = [];
  for (let s = 0; s < sessions; s++) {
    const r = release.get(s);
    const scale = r ? S.releaseScale * Math.sqrt((1 + r.z ** 2) / 2) : 1;
    const z = r?.z ?? 0;
    const cpi = r?.series === "cpi";
    // Each link is set against the noise it competes with on an average release morning.
    const spyLink = r ? shiftFor((cpi ? links.cpiSPY : links.payrollsSPY) ?? 0, S.releaseScale * S.spy) : 0;
    spy[s] = spyLink * z + scale * S.spy * heavy(rng);
    qqq[s] = S.qqq.beta * spy[s] + scale * S.qqq.own * heavy(rng) + (cpi ? shiftFor(links.qqqAdjusted ?? 0, S.releaseScale * S.qqq.own) * z : 0);
    kre[s] = S.kre.beta * spy[s] + scale * S.kre.own * heavy(rng) + (r && !cpi ? shiftFor(links.kreAdjusted ?? 0, S.releaseScale * S.kre.own) * z : 0);
    const tltBeta = S.tlt.beta[s < sessions / 2 ? 0 : 1];
    const tltLink = r ? shiftFor((cpi ? links.cpiTLT : links.payrollsTLT) ?? 0, S.releaseScale * Math.hypot(S.tlt.own, tltBeta * S.spy)) : 0;
    tlt[s] = tltBeta * (spy[s] - spyLink * z) + scale * S.tlt.own * heavy(rng) + tltLink * z;
    if (!r) continue;
    const window = (a: Float64Array) => Array.from(a.subarray(s - S.warmup, s));
    const stock = cpi ? "QQQ" : "KRE";
    const beta = overnightBeta(window(cpi ? qqq : kre), window(spy));
    events.push({
      ticker: `${r.series}-${r.i}`,
      series: r.series,
      surprise: design[r.series][r.i],
      returns: { SPY: spy[s], TLT: tlt[s], QQQ: qqq[s], KRE: kre[s] },
      betas: beta === null ? {} : { [stock]: beta },
    });
  }
  return events;
}

/**
 * The minimum-sample design: `n` surprises per series from a t₃, redrawn until each sign has at
 * least SURPRISE.minEachSign and no leverage is above SURPRISE.maxLeverage, so the minimum sample holds.
 */
export function minimumDesign(n: number, seed: number): Record<SurpriseSeries, number[]> {
  const rng = mulberry32(seed);
  const one = () => {
    for (;;) {
      const x = Array.from({ length: n }, () => t3(rng));
      const pos = x.filter((v) => v > 0).length;
      if (pos >= SURPRISE.minEachSign && n - pos >= SURPRISE.minEachSign && Math.max(...leverages(x)) <= SURPRISE.maxLeverage) return x;
    }
  };
  return { cpi: one(), payrolls: one() };
}

// ---- Tallies ----

export interface TestTally {
  /** "Some evidence" or better, "Clear link", a slope against the prediction with p < 0.05, any two-sided p < 0.05, and untested runs. */
  someOrBetter: number;
  clear: number;
  opposite: number;
  rejected: number;
  notEnough: number;
  /** Sums for means: the slope, and the stated detectable slope at "Some evidence" (per SURPRISE.per). */
  slope: number;
  detectable: number;
}

export interface SurpriseTally {
  runs: number;
  tests: Record<string, TestTally>;
  /** Runs where any of `nulls` reached "Clear link": the family-wise false rate. */
  anyClear: number;
  /** Runs where any of `nulls` reached "Some evidence" or better: how often the uncorrected label shows up somewhere (reported, no bar). */
  anySome: number;
  nulls: string[];
  ms: number;
}

export function emptySurpriseTally(nulls: readonly string[]): SurpriseTally {
  return {
    runs: 0,
    tests: Object.fromEntries(SURPRISE.tests.map((t) => [t.id, { someOrBetter: 0, clear: 0, opposite: 0, rejected: 0, notEnough: 0, slope: 0, detectable: 0 }])),
    anyClear: 0,
    anySome: 0,
    nulls: [...nulls],
    ms: 0,
  };
}

export function addSurpriseScore(tally: SurpriseTally, score: SurpriseScore): void {
  tally.runs++;
  let anyClear = false;
  let anySome = false;
  for (const t of score.tests) {
    const c = tally.tests[t.id];
    if (t.verdict === "not_enough") c.notEnough++;
    if (t.verdict === "some_evidence" || t.verdict === "clear_link") {
      c.someOrBetter++;
      if (tally.nulls.includes(t.id)) anySome = true;
    }
    if (t.verdict === "clear_link") {
      c.clear++;
      if (tally.nulls.includes(t.id)) anyClear = true;
    }
    if (t.opposite) c.opposite++;
    if (t.p !== null && t.p < 0.05) c.rejected++;
    c.slope += t.slope ?? 0;
    c.detectable += t.detectable?.some ?? 0;
  }
  if (anyClear) tally.anyClear++;
  if (anySome) tally.anySome++;
}

const pct = (count: number, n: number) => {
  if (n === 0) return "— (0 of 0)";
  const r = rateSummary(count, n);
  return `${(r.rate * 100).toFixed(2)}% (${count} of ${n}) ± ${(r.se * 100).toFixed(2)}, range ${(r.lo * 100).toFixed(2)}–${(r.hi * 100).toFixed(2)}%`;
};

/** The tally as the results document quotes it: each rate with its count, one Monte Carlo SE, and a 95% Wilson range. */
export function reportSurpriseTally(label: string, t: SurpriseTally): string {
  const lines = [`${label}: ${t.runs} runs, ${(t.ms / 1000).toFixed(0)} s`];
  for (const test of SURPRISE.tests) {
    const c = t.tests[test.id];
    const role = t.nulls.includes(test.id) ? "null" : "with a link";
    lines.push(
      `  ${test.id} (${role}): "Some evidence" or better ${pct(c.someOrBetter, t.runs)}; "Clear link" ${pct(c.clear, t.runs)}; against the prediction ${pct(c.opposite, t.runs)}; two-sided p < 0.05 ${pct(c.rejected, t.runs)}; not enough events ${c.notEnough}; mean slope ${(c.slope / t.runs).toFixed(4)}, mean detectable ${(c.detectable / t.runs).toFixed(4)}`,
    );
  }
  lines.push(`  any false "Clear link" among the null tests (${t.nulls.join(", ")}): ${pct(t.anyClear, t.runs)}`);
  lines.push(`  any false "Some evidence" or better among them (reported, no bar): ${pct(t.anySome, t.runs)}`);
  const text = lines.join("\n");
  console.log(text);
  return text;
}

/** The prereg's bars, fixed before any run (docs/prereg/surprise-study.md). */
export const SURPRISE_BARS = {
  /** A null directional test's false "Some evidence" or better (nominal 2.5%). */
  directional: 0.029,
  /** The two-sided test's (jobs and SPY) false "Some evidence" or better (nominal 5%). */
  twoSided: 0.055,
  /** Any false "Clear link" among a setting's null tests (Holm: at most 5%). */
  family: 0.055,
} as const;
