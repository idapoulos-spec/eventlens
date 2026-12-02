import { fitMarketModel } from "./market-model";
import { mulberry32, type Rng } from "./random";
import type { ResearchRow } from "./research";
import { simulateMarketRows } from "./test-helpers";
import {
  outcomeAt,
  panelInputAt,
  priceSeries,
  replayPeriod,
  scoredOnsets,
  TRACK_RECORD,
  type Moment,
  type PriceSeries,
  type ReplayPeriod,
} from "./track-record";
import { rateSummary } from "./scan-sim";
import type { ScoredOnset, TrackRecordScore, Verdict } from "./track-record-stats";
import type { TimePoint } from "./types";

// Simulated data with no true edge for the track record's null simulations
// (track-record-null-*.sim.test.ts), as docs/prereg/signal-track-record.md sets them:
// - N1, whole backtest, no link: worlds where the stocks ignore Kalshi.
// - N2, whole backtest, signals that fire with no edge: a "signal" world (a lead and a same-hour
//   link) is replayed by the frozen signal, and its onsets are scored on independent placebo worlds.
// - N3, the scoring alone, at the minimum sample and beyond: synthetic onsets whose outcomes don't
//   depend on their leans.
// test-helpers.ts is only called, so every pinned scenario's data stays the same.

/** The worlds' shape: the rating simulations' hourly design, on the expected value's scale. */
export const TRACK_SIM = {
  /** Sessions before the first meeting period, so its first decision has a full 90-day window. */
  warmup: 62,
  /** Sessions per meeting period (FOMC meetings are about six weeks apart). */
  sessionsPerMeeting: 30,
  /** Sessions after the last period, so every onset has its 5-session outcome. */
  tail: 7,
  /** The simulated chance (0–1) times this is E in bp: a 2-point move is 0.5 bp, the jump size. */
  bpPerUnit: 25,
  /** The rating simulations' design (signal-sim.ts). */
  design: { resolution: "hourly", sharedVolatility: true, kalshiInMarket: 0.1 } as const,
  /** Rows per simulated session (10:00…16:00). */
  rowsPerSession: 7,
} as const;

export interface SimTicker {
  rows: ResearchRow[];
  stock: PriceSeries;
}

export interface SimWorld {
  /** One Kalshi path and benchmark, shared by every ticker; each ticker has its own noise. */
  tickers: SimTicker[];
  closes: TimePoint[];
  closesByT: Map<number, number>;
  bench: PriceSeries;
  periods: ReplayPeriod[];
}

export interface WorldOptions {
  seed: number;
  meetings: number;
  tickers: number;
  /** % of the stock's return per pp of Kalshi's change in the same hour, and an hour later. */
  effect?: number;
  lead?: number;
}

/** A world: `tickers` stocks on one Kalshi path and benchmark, cut into meeting periods after the warm-up. */
export function simWorld({ seed, meetings, tickers, effect = 0, lead = 0 }: WorldOptions): SimWorld {
  const sessions = TRACK_SIM.warmup + meetings * TRACK_SIM.sessionsPerMeeting + TRACK_SIM.tail;
  let closesByT = new Map<number, number>();
  const list: SimTicker[] = [];
  for (let k = 0; k < tickers; k++) {
    const sim = simulateMarketRows({
      ...TRACK_SIM.design,
      sessions,
      seed,
      // The stock's own noise; the Kalshi path and the benchmark come from `seed` alone.
      noiseSeed: seed + 7_919 + 100_003 * k,
      effect,
      ...(lead !== 0 && { lagEffect: { lag: 1, effect: lead } }),
    });
    if (k === 0) closesByT = sim.closesByT;
    const rows = sim.rows.map((r) => ({ ...r, kalshiValue: r.kalshiValue === null ? null : r.kalshiValue * TRACK_SIM.bpPerUnit }));
    list.push({ rows, stock: priceSeries(rows.map((r) => ({ t: r.t, value: r.stockClose }))) });
  }
  const closes = [...closesByT].map(([t, value]) => ({ t, value })).sort((a, b) => a.t - b.t);
  const firstRow = (session: number) => list[0].rows[session * TRACK_SIM.rowsPerSession].t;
  const periods: ReplayPeriod[] = Array.from({ length: meetings }, (_, g) => ({
    meeting: `M${g}`,
    from: firstRow(TRACK_SIM.warmup + g * TRACK_SIM.sessionsPerMeeting),
    to: firstRow(TRACK_SIM.warmup + (g + 1) * TRACK_SIM.sessionsPerMeeting),
    segments: [{ from: -Infinity, rows: list[0].rows }],
  }));
  return { tickers: list, closes, closesByT, bench: priceSeries(closes), periods };
}

/** Every ticker's moments over every period, as the real replay computes them. */
export function replayWorld(world: SimWorld): Moment[][] {
  return world.tickers.map((ticker) => world.periods.flatMap((p) => replayPeriod({ ...p, segments: [{ from: -Infinity, rows: ticker.rows }] }, world.closes)));
}

/** A world's onsets scored on its own stocks (N1). */
export function ownOnsets(world: SimWorld, moments: Moment[][]): ScoredOnset[] {
  return moments.flatMap((m, k) => scoredOnsets(m, `T${k}`, world.tickers[k].stock, world.bench));
}

/**
 * A signal world's onsets scored on a placebo world (N2): same calendar, independent everything.
 * Each onset's outcome is the placebo ticker's market-adjusted return, with beta from the placebo
 * stock's own 90-day window at the decision, as the real replay takes it from the window.
 */
export function placeboOnsets(moments: Moment[][], placebo: SimWorld): ScoredOnset[] {
  return moments.flatMap((list, k) => {
    const ticker = placebo.tickers[k];
    return list
      .filter((m) => m.onset)
      .map((m) => {
        const full = panelInputAt({ rows: ticker.rows, closes: placebo.closes, asOf: m.asOf }).full;
        const beta = fitMarketModel(full, placebo.closesByT)?.beta ?? 1;
        return {
          meeting: m.meeting,
          hour: `${m.meeting}@${m.t}`,
          ticker: `T${k}`,
          direction: m.label === "buy" ? 1 : -1,
          returns: TRACK_RECORD.horizons.map((h) => {
            const o = outcomeAt(ticker.stock, placebo.bench, m.asOf, h, beta);
            if (o && o.entry <= m.asOf) throw new Error("An entry at or before its decision");
            return o?.value ?? null;
          }),
        } satisfies ScoredOnset;
      });
  });
}

// ---- N3: synthetic onsets ----

export interface SyntheticDesign {
  /** Onset hours per meeting. */
  hours: number[];
  /** Onsets (stocks) per hour: fixed, or drawn from 1…3. */
  perHour: number | "1-3";
  /** The chance an hour's lean is Buy (every stock in an hour leans the same way). */
  buyShare: number;
  /** Shift of each outcome in its lean's direction, in units of the 1-session return's sd: 0 for no edge. */
  edge?: number;
}

const normal = (rng: Rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
/** Student t with 4 degrees of freedom, scaled to unit variance. */
const heavy = (rng: Rng) => {
  let chi = 0;
  for (let i = 0; i < 4; i++) chi += normal(rng) ** 2;
  return (normal(rng) / Math.sqrt(chi / 4)) / Math.SQRT2;
};

/**
 * One synthetic track record. Outcomes don't depend on the leans unless `edge` is set. Each 1-session
 * return is a global drift (+0.3 sd: the stocks beat the benchmark overall), plus the meeting's own
 * drift (sd 0.5), plus an hour shock shared by the stocks at that hour and carried on to the
 * meeting's next hour (AR 0.6, as nearby onsets' windows overlap), plus each stock's own heavy-tailed
 * noise (sd 0.6); the 5-session return adds 4 more such sessions to it. Leans are redrawn until each
 * way has at least SCORING.minEachWay onsets, so the minimum sample holds whenever the design does.
 */
export function syntheticOnsets(design: SyntheticDesign, seed: number, minEachWay: number): ScoredOnset[] {
  const rng = mulberry32(seed);
  const counts = design.hours.map((n) => Array.from({ length: n }, () => (design.perHour === "1-3" ? 1 + Math.floor(rng() * 3) : design.perHour)));
  let leans: (1 | -1)[][];
  do {
    leans = counts.map((hours) => hours.map(() => (rng() < design.buyShare ? 1 : -1)));
    const each = (side: 1 | -1) => counts.flat().reduce((sum, n, i) => sum + (leans.flat()[i] === side ? n : 0), 0);
    if (each(1) >= minEachWay && each(-1) >= minEachWay) break;
  } while (true);
  const out: ScoredOnset[] = [];
  counts.forEach((hours, g) => {
    const drift = [0.3 + 0.5 * normal(rng), 0.3 + 0.5 * normal(rng)];
    let shock = [normal(rng), normal(rng)];
    hours.forEach((n, j) => {
      shock = shock.map((s) => 0.6 * s + 0.8 * normal(rng));
      for (let k = 0; k < n; k++) {
        const d = leans[g][j];
        const one = drift[0] + shock[0] + 0.6 * heavy(rng);
        // Four more sessions on top of the first.
        let five = one;
        for (let s = 0; s < 4; s++) five += drift[1] / 4 + 0.5 * normal(rng) + 0.6 * heavy(rng);
        five += 0.5 * shock[1];
        const shift = (design.edge ?? 0) * d;
        out.push({ meeting: `M${g}`, hour: `M${g}:${j}`, ticker: `T${k}`, direction: d, returns: [one + shift, five + 2 * shift] });
      }
    });
  });
  return out;
}

/** The minimum sample's shape (30 onsets from 15 hours in 8 meetings), and larger ones. */
export const SYNTHETIC_DESIGNS: Record<string, SyntheticDesign> = {
  "minimum, balanced": { hours: [2, 2, 2, 2, 2, 2, 2, 1], perHour: 2, buyShare: 0.5 },
  "minimum, one meeting holding half": { hours: [8, 1, 1, 1, 1, 1, 1, 1], perHour: 2, buyShare: 0.5 },
  "minimum, 85% Buy": { hours: [2, 2, 2, 2, 2, 2, 2, 1], perHour: 2, buyShare: 0.85 },
  "about 100 onsets, balanced": { hours: Array.from({ length: 20 }, (_, g) => 2 + (g % 2)), perHour: "1-3", buyShare: 0.5 },
  "about 100 onsets, 85% Buy": { hours: Array.from({ length: 20 }, (_, g) => 2 + (g % 2)), perHour: "1-3", buyShare: 0.85 },
};

// ---- Tallies ----

export interface VerdictTally {
  runs: number;
  verdicts: Record<Verdict, number>;
  /** Scored onsets and distinct onset hours per run. */
  onsets: number[];
  hours: number[];
  /** "Some evidence" or better, and "Holds up so far": the false positives the bars limit. */
  someOrBetter: number;
  holdsUp: number;
  ms: number;
}

export function emptyTally(): VerdictTally {
  return { runs: 0, verdicts: { not_enough: 0, no_evidence: 0, some_evidence: 0, holds_up: 0 }, onsets: [], hours: [], someOrBetter: 0, holdsUp: 0, ms: 0 };
}

export function addScore(t: VerdictTally, s: TrackRecordScore): void {
  t.runs++;
  t.verdicts[s.verdict]++;
  t.onsets.push(s.onsets);
  t.hours.push(s.onsetHours);
  if (s.verdict === "some_evidence" || s.verdict === "holds_up") t.someOrBetter++;
  if (s.verdict === "holds_up") t.holdsUp++;
}

const pct = (count: number, n: number) => {
  if (n === 0) return "— (0 of 0)";
  const r = rateSummary(count, n);
  return `${(r.rate * 100).toFixed(1)}% (${count} of ${n}) ± ${(r.se * 100).toFixed(1)}, range ${(r.lo * 100).toFixed(1)}–${(r.hi * 100).toFixed(1)}%`;
};
const median = (v: number[]) => {
  if (v.length === 0) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** The tally as the results document quotes it: each rate with its count, one Monte Carlo SE, and a 95% Wilson range. */
export function reportTally(label: string, t: VerdictTally): string {
  const lines = [
    `${label}: ${t.runs} runs, ${(t.ms / 1000).toFixed(0)} s`,
    `  Not enough history yet: ${pct(t.verdicts.not_enough, t.runs)}`,
    `  No evidence it works: ${pct(t.verdicts.no_evidence, t.runs)}`,
    `  Some evidence: ${pct(t.verdicts.some_evidence, t.runs)}`,
    `  Holds up so far: ${pct(t.verdicts.holds_up, t.runs)}`,
    `  false "Some evidence" or better (bar 5.2%): ${pct(t.someOrBetter, t.runs)}`,
    `  false "Holds up so far" (bar 1%): ${pct(t.holdsUp, t.runs)}`,
    `  scored onsets per run: median ${median(t.onsets)}, range ${Math.min(...t.onsets)}–${Math.max(...t.onsets)}; distinct onset hours: median ${median(t.hours)}, range ${Math.min(...t.hours)}–${Math.max(...t.hours)}`,
  ];
  const text = lines.join("\n");
  console.log(text);
  return text;
}

/** The prereg's bars, fixed before any run: false "Some evidence" or better at most 5.2%, false "Holds up so far" at most 1%. */
export const NULL_BARS = { someOrBetter: 0.052, holdsUp: 0.01 } as const;
