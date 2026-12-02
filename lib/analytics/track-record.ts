// DISPLAY_TIME_ZONE is New York; session.ts is imported directly, as in signal.ts.
import { DISPLAY_TIME_ZONE } from "@/lib/format";
import { timeZoneOffsetMs } from "@/lib/market-data/session";
import { computeChanges, type ChangePoint } from "./changes";
import { calibrationFor, evidenceRating, type EvidenceRating } from "./evidence";
import { ALPHA } from "./inference";
import { COMPUTE_SETTINGS, panelCore, secondaryLeaveOneOutSteps, secondarySignalCheckSteps, type PanelCore, type PanelInput } from "./panel";
import { rowsSince, type ResearchRow, type Resolution } from "./research";
import { pendingSlots, SIGNAL, signalDecision, type SignalDecision, type SignalInput, type SignalRule } from "./signal";
import { drain } from "./steps";
import type { ScoredOnset } from "./track-record-stats";
import type { TimePoint } from "./types";

/**
 * The experimental signal's track record: a walk-forward replay of past Fed decisions with the
 * signal frozen as v0.17.0 shipped it (signal.ts and everything it reads are only called, never
 * changed). Everything here was fixed in docs/prereg/signal-track-record.md before any real data
 * was replayed. This file holds the replay's settings and its pure parts: the signal at one
 * moment, the replay of a meeting period with its onsets, and each onset's outcome. Scoring is
 * track-record-stats.ts.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The replay's settings: the page's defaults for a Fed decision event. */
export const TRACK_RECORD = {
  /** The page's default window (days) and resolution. */
  windowDays: 90,
  resolution: "hourly" as Resolution,
  /** An event's expected value (bp): its scale and the page's default hourly jump size. */
  scale: 1,
  threshold: 0.5,
  /**
   * The decision is made this long after the window's last row: the earliest the page could show
   * that row (a bar counts once it closed this long before; topOfHourCloses, BENCHMARK_SETTLE_MS).
   */
  asOfDelayMs: 5 * 60 * 1000,
  /** The benchmark's closes the page passes reach this far back (lib/history/window.ts STOCK_HISTORY_MS). */
  closesBackMs: 100 * DAY_MS,
  /** Outcomes: the stock's market-adjusted return over this many trading sessions after the entry. */
  horizons: [1, 5] as const,
} as const;

// ---- The prefilter ----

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

// ---- The signal at one moment ----

/** How many of `items` (sorted by t) have t ≤ `t`. */
function countUpTo(items: readonly { t: number }[], t: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface MomentInput {
  /** The front event's rows against the stock, oldest first. They may reach past the as-of time: they're cut here. */
  rows: readonly ResearchRow[];
  /** The benchmark's hourly closes, oldest first (cut here too). */
  closes: readonly TimePoint[];
  /** When the decision is made (ms). */
  asOf: number;
}

export interface MomentSignal {
  decision: SignalDecision;
  /** The window's market-model beta, for scoring the outcome; null without a market model. */
  beta: number | null;
  /** The window's last row. */
  end: ResearchRow | null;
}

/** What the page would load at `asOf`: the rows and benchmark closes settled by then, its default window. */
export function panelInputAt({ rows, closes, asOf }: MomentInput): PanelInput {
  const settled = asOf - TRACK_RECORD.asOfDelayMs;
  const from = asOf - TRACK_RECORD.windowDays * DAY_MS;
  const loaded = rows.slice(0, countUpTo(rows, settled));
  const firstClose = countUpTo(closes, asOf - TRACK_RECORD.closesBackMs - 1);
  return {
    full: rowsSince(loaded, from),
    from,
    resolution: TRACK_RECORD.resolution,
    scale: TRACK_RECORD.scale,
    closes: closes.slice(firstClose, countUpTo(closes, settled)),
    returns: "adjusted",
  };
}

/**
 * The card's badge, as far as the signal needs it. With a significant primary test it's exactly
 * the page's (evidenceRating with the leave-one-out check; the detectable size is computed only
 * when p ≥ 0.05). Otherwise it's Not enough data or No clear link, both below Moderate, so S7
 * holds either way; the detectable size that tells them apart isn't computed, and the level
 * returned is Not enough data. As in signal-sim.ts.
 */
function badge(input: PanelInput, core: PanelCore): EvidenceRating["level"] {
  const primary = core.market?.primary ?? null;
  const calibration = calibrationFor(input.resolution, TRACK_RECORD.windowDays, false);
  const significant = primary?.p != null && primary.p < ALPHA;
  const leaveOneOut = significant ? drain(secondaryLeaveOneOutSteps(input, core)) : null;
  return evidenceRating({ primary, fragility: core.fragility, leaveOneOut, detectable: null, calibration }).level;
}

/**
 * The frozen signal at one moment, exactly as the page works it out from the same rows
 * (bottomLineSignal), computing only what the rules need to decide the label: the lead's check
 * once a Kalshi-first lead passes alone, and the card's badge once the lead rates Moderate or
 * Strong. Every test runs at the page's 999 draws.
 */
export function signalAt(moment: MomentInput): MomentSignal {
  const input = panelInputAt(moment);
  const core = panelCore(input);
  const adjusted = core.shown === "adjusted";
  const end = core.rows.length > 0 ? core.rows[core.rows.length - 1] : null;
  const base: Omit<SignalInput, "card" | "check"> = {
    lags: adjusted ? core.lags : null,
    calibration: calibrationFor(input.resolution, TRACK_RECORD.windowDays, false),
    changes: adjusted ? core.market!.abnormal! : core.series.changes,
    end,
    resolution: input.resolution,
    threshold: TRACK_RECORD.threshold,
  };
  const result = (decision: SignalDecision): MomentSignal => ({ decision, beta: core.market?.model?.beta ?? null, end });

  // S1–S4 need neither check.
  const first = signalDecision({ ...base, card: "pending", check: undefined });
  if (first.rule !== "pending") return result(first);
  const check = drain(secondarySignalCheckSteps(input, core, first.lead!.lag, first.lead!.test));
  // A badge of Strong can't decide anything before S7, so this shows whether the lead itself holds (S6).
  const probe = signalDecision({ ...base, card: "strong", check });
  if (probe.rule === "weak_lead") return result(probe);
  return result(signalDecision({ ...base, card: badge(input, core), check }));
}

// ---- The replay of one meeting period ----

export interface ReplaySegment {
  /** These rows serve decisions from here on (ms), until the next segment's `from`. */
  from: number;
  /** The front event's rows against the stock, oldest first, from at least 90 days before `from`. */
  rows: readonly ResearchRow[];
}

export interface ReplayPeriod {
  /** The front meeting's event: the cluster its onsets belong to. */
  meeting: string;
  /** Decisions made in [from, to) read this period's front event. */
  from: number;
  to: number;
  /**
   * Its rows, oldest segment first. An outcome market listed during the period starts a new
   * segment, so a market listed later never changes an earlier decision; usually there's one.
   */
  segments: readonly ReplaySegment[];
}

export type MomentLabel = "buy" | "sell" | "hold";

export interface Moment {
  meeting: string;
  /** The window's last row (ms) and when the decision is made. */
  t: number;
  asOf: number;
  label: MomentLabel;
  /** The rule that decided, or "prefilter" when Kalshi's recent moves couldn't reach the jump size (a hold). */
  rule: SignalRule | "prefilter";
  /** A lean's lead (hours). */
  lag: number | null;
  /** The window's market-model beta, for a lean. */
  beta: number | null;
  /** The first hour of a lean, after a hold or the opposite lean: only onsets are scored. */
  onset: boolean;
}

/**
 * Every moment of a period: each row whose decision time falls in the period (in its segment).
 * Moments where no lean was possible (mayLean) hold without computing the signal; the others get
 * the frozen signal. A lean is an onset when the moment before it in the period wasn't the same
 * lean (the period's first moment counts as following a hold).
 */
export function replayPeriod(period: ReplayPeriod, closes: readonly TimePoint[], signal: (m: MomentInput) => MomentSignal = signalAt): Moment[] {
  const moments: Moment[] = [];
  let previous: MomentLabel = "hold";
  period.segments.forEach((segment, i) => {
    const from = Math.max(period.from, segment.from);
    const to = Math.min(period.to, i + 1 < period.segments.length ? period.segments[i + 1].from : Infinity);
    const { changes } = computeChanges([...segment.rows], TRACK_RECORD.scale);
    for (const row of segment.rows) {
      const asOf = row.t + TRACK_RECORD.asOfDelayMs;
      if (asOf < from || asOf >= to) continue;
      let label: MomentLabel = "hold";
      let rule: Moment["rule"] = "prefilter";
      let lag: number | null = null;
      let beta: number | null = null;
      if (mayLean(changes, row, TRACK_RECORD.resolution, TRACK_RECORD.threshold)) {
        const s = signal({ rows: segment.rows, closes, asOf });
        rule = s.decision.rule;
        if (s.decision.label === "buy" || s.decision.label === "sell") {
          label = s.decision.label;
          lag = s.decision.lead!.lag;
          beta = s.beta;
        }
      }
      moments.push({ meeting: period.meeting, t: row.t, asOf, label, rule, lag, beta, onset: label !== "hold" && label !== previous });
      previous = label;
    }
  });
  return moments;
}

// ---- Outcomes ----

/** Close-stamped bars (30-minute bars in the real replay), oldest first, with each one's session. */
export interface PriceSeries {
  t: Float64Array;
  close: Float64Array;
  /** The bar's session: consecutive bars more than 3 hours apart start a new one. */
  session: Int32Array;
  /** Each session's first bar. */
  sessionStart: number[];
  byT: Map<number, number>;
}

/** Bars further apart than this belong to different sessions (as lib/market-data/session.ts). */
const SESSION_GAP_MS = 3 * HOUR_MS;

export function priceSeries(points: readonly TimePoint[]): PriceSeries {
  const n = points.length;
  const t = new Float64Array(n);
  const close = new Float64Array(n);
  const session = new Int32Array(n);
  const sessionStart: number[] = [];
  const byT = new Map<number, number>();
  let s = -1;
  points.forEach((p, i) => {
    if (i === 0 || p.t - points[i - 1].t > SESSION_GAP_MS) {
      s++;
      sessionStart.push(i);
    }
    t[i] = p.t;
    close[i] = p.value;
    session[i] = s;
    byT.set(p.t, i);
  });
  return { t, close, session, sessionStart, byT };
}

/** Milliseconds since New York midnight, for "the same clock time" on another day. */
export type ClockOf = (t: number) => number;

export const newYorkClock: ClockOf = (t) => {
  const local = t + timeZoneOffsetMs(t, DISPLAY_TIME_ZONE);
  return ((local % DAY_MS) + DAY_MS) % DAY_MS;
};

export interface Outcome {
  /** When the position is entered and left (ms): bar closes. */
  entry: number;
  exit: number;
  /** ln(stock exit/entry) − beta × ln(benchmark exit/entry). Never stored or shown. */
  value: number;
}

/**
 * Where an onset's position is entered and left, by bar index in `stock`, from times alone: entry
 * is the close of the first bar ending after the as-of time (later that session, or, if none ends
 * after it that session, the next session's first bar); exit is the last bar ending at or before
 * the entry's New York clock time, `h` sessions after the entry's session. Null without such bars.
 */
export function entryExitAt(stock: PriceSeries, asOf: number, h: number, clockOf: ClockOf = newYorkClock): { entry: number; exit: number } | null {
  let lo = 0;
  let hi = stock.t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stock.t[mid] <= asOf) lo = mid + 1;
    else hi = mid;
  }
  const e = lo;
  if (e >= stock.t.length) return null;
  const exitSession = stock.session[e] + h;
  if (exitSession >= stock.sessionStart.length) return null;
  const clock = clockOf(stock.t[e]);
  const first = stock.sessionStart[exitSession];
  const end = exitSession + 1 < stock.sessionStart.length ? stock.sessionStart[exitSession + 1] : stock.t.length;
  let x = -1;
  for (let i = first; i < end && clockOf(stock.t[i]) <= clock; i++) x = i;
  return x < 0 ? null : { entry: e, exit: x };
}

/**
 * The stock's market-adjusted return over `h` sessions after a decision made at `asOf`, entered and
 * left as entryExitAt says. The benchmark must have bars at both times. Null when either side lacks a bar.
 */
export function outcomeAt(stock: PriceSeries, benchmark: PriceSeries, asOf: number, h: number, beta: number, clockOf: ClockOf = newYorkClock): Outcome | null {
  const ix = entryExitAt(stock, asOf, h, clockOf);
  if (!ix) return null;
  const { entry: e, exit: x } = ix;
  const be = benchmark.byT.get(stock.t[e]);
  const bx = benchmark.byT.get(stock.t[x]);
  if (be === undefined || bx === undefined) return null;
  const value = Math.log(stock.close[x] / stock.close[e]) - beta * Math.log(benchmark.close[bx] / benchmark.close[be]);
  return { entry: stock.t[e], exit: stock.t[x], value };
}

/**
 * A ticker's onsets with their outcomes at each horizon, ready for scoring. An entry is never at or
 * before the decision: that would score a lean on a price it had already seen.
 */
export function scoredOnsets(moments: readonly Moment[], ticker: string, stock: PriceSeries, benchmark: PriceSeries): ScoredOnset[] {
  return moments
    .filter((m) => m.onset)
    .map((m) => ({
      meeting: m.meeting,
      hour: `${m.meeting}@${m.t}`,
      ticker,
      direction: m.label === "buy" ? 1 : -1,
      returns: TRACK_RECORD.horizons.map((h) => {
        const o = outcomeAt(stock, benchmark, m.asOf, h, m.beta!);
        if (o && o.entry <= m.asOf) throw new Error("An entry at or before its decision");
        return o?.value ?? null;
      }),
    }));
}
