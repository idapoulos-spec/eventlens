import { describe, expect, it } from "vitest";
import type { ChangePoint } from "./changes";
import { calibrationFor } from "./evidence";
import type { Fragility, LeaveOneOut } from "./fragility";
import type { TestResult } from "./inference";
import type { LagCorrelation } from "./lead-lag";
import { HOUR_MS } from "./probability";
import { mulberry32 } from "./random";
import { signalDecision, type SignalCheck } from "./signal";
import { leanSlots, mayLean, ROUNDING_SLACK, TRACK_RECORD } from "./track-record";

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
