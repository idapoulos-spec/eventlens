import { describe, expect, it } from "vitest";
import { STOCK_HISTORY_MS } from "@/lib/history/window";
import { BENCHMARK_SETTLE_MS } from "@/lib/market-data/benchmark-series";
import type { ChangePoint } from "./changes";
import { calibrationFor, evidenceRating } from "./evidence";
import type { Fragility, LeaveOneOut } from "./fragility";
import type { TestResult } from "./inference";
import type { LagCorrelation } from "./lead-lag";
import { HOUR_MS } from "./probability";
import { mulberry32 } from "./random";
import type { DetectableCorrelation } from "./correlation-test";
import { panelCore, secondarySignalCheckSteps } from "./panel";
import { panelRunner, runJob } from "./panel-jobs";
import type { ResearchRow } from "./research";
import { signalDecision, type SignalCheck, type SignalDecision } from "./signal";
import { signalDataSet } from "./signal-sim";
import { drain } from "./steps";
import {
  leanSlots,
  mayLean,
  newYorkClock,
  outcomeAt,
  panelInputAt,
  priceSeries,
  replayPeriod,
  ROUNDING_SLACK,
  signalAt,
  TRACK_RECORD,
  type MomentInput,
  type MomentSignal,
} from "./track-record";

// 13:00 New York (EST) on Wednesday 2026-01-07, as in signal.test.ts.
const ONE_PM = Date.UTC(2026, 0, 7, 18);
const at = (t: number) => ({ t, step: Math.round(t / HOUR_MS) });
const change = (t: number, kalshiChange: number): ChangePoint => ({ ...at(t), kalshiChange, logReturn: 0 });

describe("the slots a lean could count", () => {
  it("joins the pending slots of leads of 1, 2, and 3 hours", () => {
    const s = at(ONE_PM).step;
    expect([...leanSlots(at(ONE_PM), "hourly")].sort()).toEqual([s - 2, s - 1, s]);
    // 3 PM: a 1-hour lead's slot is 3 PM, a 2-hour lead's 2 PM, a 3-hour lead's 1 PM.
    expect([...leanSlots(at(ONE_PM + 2 * HOUR_MS), "hourly")].sort()).toEqual([s, s + 1, s + 2]);
    // 4 PM: nothing can play out by the close.
    expect(leanSlots(at(ONE_PM + 3 * HOUR_MS), "hourly").size).toBe(0);
  });
});

describe("mayLean", () => {
  it("adds the absolute changes in those slots, allowing for the move's rounding to one decimal", () => {
    expect(ROUNDING_SLACK).toBeCloseTo(0.05, 8);
    const end = at(ONE_PM);
    expect(mayLean([change(ONE_PM, 0.3), change(ONE_PM - HOUR_MS, -0.15)], end, "hourly", 0.5)).toBe(true);
    expect(mayLean([change(ONE_PM, 0.45)], end, "hourly", 0.5)).toBe(true);
    expect(mayLean([change(ONE_PM, 0.44)], end, "hourly", 0.5)).toBe(false);
    // A change 3 hours before the end can't be pending for any lead up to 3 hours.
    expect(mayLean([change(ONE_PM - 3 * HOUR_MS, 5)], end, "hourly", 0.5)).toBe(false);
    expect(mayLean([change(ONE_PM + 3 * HOUR_MS, 5)], at(ONE_PM + 3 * HOUR_MS), "hourly", 0.5)).toBe(false);
  });

  it("is never false when the frozen signal leans (random changes, every lead, the event's jump size)", () => {
    const quiet = { estimate: 0.01, ci: [-0.1, 0.12], p: 0.6, holm: 1, bh: 0.9, role: "exploratory", family: "lead_lag", n: 300 };
    const passing = { estimate: 0.2, ci: [0.05, 0.35], p: 0.001, holm: 0.006, bh: 0.003, role: "exploratory", family: "lead_lag", n: 300 };
    const family = (lead: number) =>
      [-3, -2, -1, 0, 1, 2, 3].map((lag) => ({
        lag,
        test: { ...(lag === lead ? passing : quiet), ...(lag === 0 && { role: "primary", family: null, holm: null, bh: null }) } as unknown as TestResult,
      })) as unknown as LagCorrelation[];
    const stable: SignalCheck = { fragility: { movement: { effective: 25 } } as Fragility, leaveOneOut: { flips: 0, runs: [] } as unknown as LeaveOneOut };
    const rng = mulberry32(9_099_001);
    let leans = 0;
    for (let i = 0; i < 5_000; i++) {
      // An end between 10 AM and 4 PM, and changes in the 5 hours up to it, some of them tiny.
      const end = at(ONE_PM + (Math.floor(rng() * 7) - 3) * HOUR_MS);
      const changes = [0, 1, 2, 3, 4].flatMap((h) => (rng() < 0.7 ? [change(end.t - h * HOUR_MS, Math.round((rng() - 0.5) * 120) / 100)] : []));
      const may = mayLean(changes, end, "hourly", TRACK_RECORD.threshold);
      for (const lead of [1, 2, 3]) {
        const d = signalDecision({
          lags: family(lead),
          card: "moderate",
          check: stable,
          calibration: calibrationFor("hourly", 90, false),
          changes,
          end,
          resolution: "hourly",
          threshold: TRACK_RECORD.threshold,
        });
        if (d.rule === "lean") {
          leans++;
          expect(may, JSON.stringify({ end, changes, lead })).toBe(true);
        }
      }
    }
    // The cases reach both outcomes.
    expect(leans).toBeGreaterThan(500);
  });
});

describe("the replay's settings", () => {
  it("are the page's: the settle time and how far back the benchmark's closes reach", () => {
    expect(TRACK_RECORD.asOfDelayMs).toBe(BENCHMARK_SETTLE_MS);
    expect(TRACK_RECORD.closesBackMs).toBe(STOCK_HISTORY_MS);
  });
});

// ---- Outcomes ----

const MIN = 60 * 1000;
const DAY = 24 * HOUR_MS;
// Monday 2026-01-05, 9:30 New York (EST) = 14:30 UTC.
const OPEN = Date.UTC(2026, 0, 5, 14, 30);

/** 30-minute bars closing 10:00…16:00 New York on 8 weekdays, the third an early close at 13:00; prices from `price`. */
function bars(price: (t: number, i: number) => number) {
  const out: { t: number; value: number }[] = [];
  const days = [0, 1, 2, 3, 4, 7, 8, 9];
  days.forEach((d, k) => {
    const last = k === 2 ? 7 : 13;
    for (let b = 1; b <= last; b++) {
      const t = OPEN + d * DAY + b * 30 * MIN;
      out.push({ t, value: price(t, out.length) });
    }
  });
  return out;
}
const ny = (dayOffset: number, h: number, m = 0) => OPEN + dayOffset * DAY + (h - 9) * HOUR_MS + (m - 30) * MIN;

describe("an onset's outcome", () => {
  const stockPoints = bars((_t, i) => 100 * Math.exp(0.001 * i));
  const benchPoints = bars((_t, i) => 400 * Math.exp(0.0005 * i));
  const stock = priceSeries(stockPoints);
  const bench = priceSeries(benchPoints);

  it("enters at the first bar closing after the as-of time and leaves h sessions later at that clock time", () => {
    const asOf = ny(0, 13, 5);
    const one = outcomeAt(stock, bench, asOf, 1, 1.2)!;
    expect(one.entry).toBe(ny(0, 13, 30));
    expect(one.entry).toBeGreaterThan(asOf);
    expect(one.exit).toBe(ny(1, 13, 30));
    const five = outcomeAt(stock, bench, asOf, 5, 1.2)!;
    // Sessions 0…4 are Mon–Fri; the fifth after Monday is the next Monday.
    expect(five.exit).toBe(ny(7, 13, 30));
    // ln(S_x/S_e) − β ln(M_x/M_e), with bar indexes 13 apart.
    expect(one.value).toBeCloseTo(0.001 * 13 - 1.2 * 0.0005 * 13, 12);
    expect(newYorkClock(one.entry)).toBe(newYorkClock(one.exit));
  });

  it("at the close, enters at the next session's first bar and leaves at that clock time", () => {
    const asOf = ny(0, 16, 5);
    const o = outcomeAt(stock, bench, asOf, 1, 1)!;
    expect(o.entry).toBe(ny(1, 10));
    expect(o.exit).toBe(ny(2, 10));
    // The early close's 13:00 bar is that session's last; at 13:05 the next bar is the next session's first.
    const early = outcomeAt(stock, bench, ny(2, 13, 5), 1, 1)!;
    expect(early.entry).toBe(ny(3, 10));
    expect(early.entry).toBeGreaterThan(ny(2, 13, 5));
  });

  it("leaves an early close at its last bar before the entry's clock time", () => {
    // Entered Monday 15:30; two sessions later is the early close, whose last bar is 13:00.
    expect(outcomeAt(stock, bench, ny(0, 15, 5), 2, 1)!.exit).toBe(ny(2, 13));
  });

  it("is null without the benchmark's bar at either end, or without h sessions after the entry", () => {
    const gappy = priceSeries(benchPoints.filter((p) => p.t !== ny(1, 13, 30)));
    expect(outcomeAt(stock, gappy, ny(0, 13, 5), 1, 1)).toBeNull();
    expect(outcomeAt(stock, bench, ny(7, 13, 5), 5, 1)).toBeNull();
  });
});

// ---- The replay ----

/** Hourly rows 10:00…16:00 New York on weekdays from OPEN, with E stepping by `moves[i]` into row i. */
function hourlyRows(sessions: number, moves: (i: number) => number): ResearchRow[] {
  const rows: ResearchRow[] = [];
  let e = 0;
  let d = 0;
  for (let s = 0; s < sessions; s++, d++) {
    if (d % 7 === 5) d += 2;
    for (let h = 10; h <= 16; h++) {
      const t = ny(d, h);
      e += moves(rows.length);
      rows.push({ t, step: Math.round(t / HOUR_MS), stockClose: 100, kalshiValue: e, kalshiSource: null, kalshiAsOf: t, exclusion: null });
    }
  }
  return rows;
}

describe("replaying a period", () => {
  it("computes the signal only where a lean is possible, and scores a lean only at its onset", () => {
    // E jumps 1 bp into 11:00, 12:00, and 13:00 on the third session; nothing else moves.
    const rows = hourlyRows(4, (i) => (i >= 15 && i <= 17 ? 1 : 0));
    const labels: Record<number, "buy" | "sell" | "hold"> = { [rows[15].t]: "buy", [rows[16].t]: "buy", [rows[17].t]: "sell", [rows[18].t]: "sell" };
    const asked: number[] = [];
    const fake = ({ asOf }: MomentInput): MomentSignal => {
      const t = asOf - TRACK_RECORD.asOfDelayMs;
      asked.push(t);
      const label = labels[t] ?? "hold";
      return { decision: { label, rule: label === "hold" ? "no_lead" : "lean", lead: { lag: 1 } } as unknown as SignalDecision, beta: 1, end: null };
    };
    const period = { meeting: "E", from: rows[7].t + TRACK_RECORD.asOfDelayMs, to: rows[27].t, segments: [{ from: -Infinity, rows }] };
    const moments = replayPeriod(period, [], fake);
    // Rows 7…26: the period starts with row 7's decision and ends before row 27's.
    expect(moments.map((m) => m.t)).toEqual(rows.slice(7, 27).map((r) => r.t));
    // 11:00–13:00 moved, so 11:00 through 15:00 (whose slots reach back 2 hours) may lean; 16:00 can't.
    expect(asked).toEqual(rows.slice(15, 20).map((r) => r.t));
    expect(moments.filter((m) => m.rule === "prefilter").every((m) => m.label === "hold")).toBe(true);
    expect(moments.filter((m) => m.onset).map((m) => [m.t, m.label])).toEqual([
      [rows[15].t, "buy"],
      [rows[17].t, "sell"],
    ]);
  });

  it("reads a later segment's rows from its start, and a lean running across the boundary is still one onset", () => {
    const rows = hourlyRows(4, (i) => (i >= 15 && i <= 17 ? 1 : 0));
    const later = rows.map((r) => ({ ...r, kalshiValue: r.kalshiValue! * 2 }));
    const seen: number[] = [];
    const fake = ({ rows: r, asOf }: MomentInput): MomentSignal => {
      seen.push(r === later ? 2 : 1);
      const t = asOf - TRACK_RECORD.asOfDelayMs;
      const label = t >= rows[15].t && t <= rows[17].t ? "buy" : "hold";
      return { decision: { label, rule: label === "hold" ? "no_lead" : "lean", lead: { lag: 1 } } as unknown as SignalDecision, beta: 1, end: null };
    };
    const split = rows[16].t + TRACK_RECORD.asOfDelayMs;
    const period = { meeting: "E", from: rows[7].t, to: rows[27].t, segments: [{ from: -Infinity, rows }, { from: split, rows: later }] };
    const moments = replayPeriod(period, [], fake);
    expect(moments.map((m) => m.t)).toEqual(rows.slice(7, 27).map((r) => r.t));
    expect(seen).toEqual([1, 2, 2, 2, 2]);
    expect(moments.filter((m) => m.onset).map((m) => m.t)).toEqual([rows[15].t]);
  });

  it("cuts every input at the as-of time: rows and closes settled by then, the last 90 days", () => {
    const rows = hourlyRows(70, () => 0);
    const closes = rows.map((r) => ({ t: r.t, value: 1 }));
    const asOf = rows[300].t + TRACK_RECORD.asOfDelayMs;
    const input = panelInputAt({ rows, closes, asOf });
    expect(input.full.at(-1)!.t).toBe(rows[300].t);
    expect(input.full[0].t).toBeGreaterThan(asOf - 90 * DAY);
    expect(input.closes!.at(-1)!.t).toBe(rows[300].t);
    expect(input.from).toBe(asOf - 90 * DAY);
    // A bar that closed less than 5 minutes before isn't settled.
    expect(panelInputAt({ rows, closes, asOf: rows[300].t + 4 * MIN }).full.at(-1)!.t).toBe(rows[299].t);
  });
});

/** The page's own path: the panel's core, its secondary job (detectable size and leave-one-out), the card's rating, and the signal job. */
function signalThroughPanel(moment: MomentInput): SignalDecision {
  const input = panelInputAt(moment);
  const core = panelCore(input);
  let detectable: DetectableCorrelation | null | undefined;
  let loo: Parameters<typeof evidenceRating>[0]["leaveOneOut"];
  runJob(panelRunner(), { kind: "secondary", key: "s", coreKey: "s", input }, (m) => {
    if (m.kind === "detectable") detectable = m.value;
    if (m.kind === "leave_one_out") loo = m.value;
  });
  const calibration = calibrationFor("hourly", 90, false);
  const card = evidenceRating({ primary: core.market!.primary, fragility: core.fragility, leaveOneOut: loo, detectable, calibration }).level;
  const base = { lags: core.lags, card, calibration, changes: core.market!.abnormal!, end: core.rows[core.rows.length - 1], resolution: "hourly" as const, threshold: TRACK_RECORD.threshold };
  const first = signalDecision({ ...base, check: undefined });
  if (first.rule !== "pending") return first;
  return signalDecision({ ...base, check: drain(secondarySignalCheckSteps(input, core, first.lead!.lag, first.lead!.test)) });
}

describe("the signal at a moment", () => {
  // Simulated hourly data with a lead and a same-hour link, ending at 1 PM right after a 3-point move, on the E
  // scale. These seeds reach a Sell and a Buy (S10), a weak lead (S6), both ways (S4), and a badge below Moderate
  // with p ≥ 0.05 (S7), where the page also computes the detectable size and the replay doesn't.
  for (const seed of [9_099_501, 9_099_502, 9_099_503, 9_099_504, 9_099_506]) {
    it(`is the page's, label and rule (seed ${seed})`, () => {
      const { full, closesByT } = signalDataSet({ window: 62, seed, lead: 0.3, effect: 0.3 });
      const rows = full.map((r) => ({ ...r, kalshiValue: r.kalshiValue === null ? null : r.kalshiValue * 25 }));
      const moment = { rows, closes: [...closesByT].map(([t, value]) => ({ t, value })), asOf: rows.at(-1)!.t + TRACK_RECORD.asOfDelayMs };
      const ours = signalAt(moment);
      const page = signalThroughPanel(moment);
      expect({ label: ours.decision.label, rule: ours.decision.rule }).toEqual({ label: page.label, rule: page.rule });
      if (page.label === "buy" || page.label === "sell") expect(ours.decision.level).toBe(page.level);
      expect(ours.beta).not.toBeNull();
    }, 60_000);
  }
});
