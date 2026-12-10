import { describe, expect, it } from "vitest";
import { addSurpriseScore, emptySurpriseTally, minimumDesign, REAL_DESIGN, reportSurpriseTally, simEvents, SURPRISE_BARS, type SurpriseTally } from "./surprise-sim";
import { scoreSurpriseStudy, SURPRISE } from "./surprise-stats";

// The surprise study's null simulations N1 and N2, and its power (docs/prereg/surprise-study.md,
// fixed before this file first ran; it runs once, and CI's run on the prereg commit is the run of
// record). N3, the market moving while the sectors move only with their β, is in
// surprise-null-market.sim.test.ts, so each file is its own CI job of reasonable length.
// - N1: the real design (each event's surprise from the inventory) with no link anywhere.
// - N2: the minimum sample, 25 events per series with heavy-tailed surprises.
// - Power, reported without a bar: CPI and TLT at three true correlations in the real design.

const SIMULATION_TIMEOUT = 2_400_000;
const RUNS = 20_000;
const POWER_RUNS = 2_000;
const ALL = SURPRISE.tests.map((t) => t.id);

/** Every null test within its bar, and the family's false "Clear link" within its own: all checked, all reported. */
function expectWithinBars(tally: SurpriseTally): void {
  for (const id of tally.nulls) {
    const test = SURPRISE.tests.find((t) => t.id === id)!;
    const bar = test.predicted === 0 ? SURPRISE_BARS.twoSided : SURPRISE_BARS.directional;
    expect.soft(tally.tests[id].someOrBetter / tally.runs, `${id}: false "Some evidence" or better`).toBeLessThanOrEqual(bar);
  }
  expect.soft(tally.anyClear / tally.runs, 'any false "Clear link"').toBeLessThanOrEqual(SURPRISE_BARS.family);
}

describe("the surprise study with no link", () => {
  it("N1, the real design: within the bars", () => {
    const start = performance.now();
    const tally = emptySurpriseTally(ALL);
    for (let r = 0; r < RUNS; r++) addSurpriseScore(tally, scoreSurpriseStudy(simEvents(REAL_DESIGN, 9_300_000 + r), { intervals: false }));
    tally.ms = performance.now() - start;
    reportSurpriseTally("N1, the real design (42 CPI, 37 jobs events), no link", tally);
    // The real design meets the minimum sample in every run.
    for (const id of ALL) expect(tally.tests[id].notEnough).toBe(0);
    expectWithinBars(tally);
  }, SIMULATION_TIMEOUT);

  it("N2, the minimum sample (25 events per series): within the bars", () => {
    const start = performance.now();
    const tally = emptySurpriseTally(ALL);
    for (let r = 0; r < RUNS; r++) addSurpriseScore(tally, scoreSurpriseStudy(simEvents(minimumDesign(25, 9_400_000 + r), 9_450_000 + r), { intervals: false }));
    tally.ms = performance.now() - start;
    reportSurpriseTally("N2, the minimum sample (25 events per series), no link", tally);
    for (const id of ALL) expect(tally.tests[id].notEnough).toBe(0);
    expectWithinBars(tally);
  }, SIMULATION_TIMEOUT);
});

describe("power: CPI and TLT with a true link, the real design", () => {
  for (const [k, rho] of [0.3, 0.4, 0.5].entries()) {
    it(`correlation about ${rho}: reported, without a bar`, () => {
      const start = performance.now();
      const tally = emptySurpriseTally(ALL.filter((id) => id !== "cpi:TLT"));
      for (let r = 0; r < POWER_RUNS; r++) addSurpriseScore(tally, scoreSurpriseStudy(simEvents(REAL_DESIGN, 9_600_000 + 10_000 * k + r, { cpiTLT: -rho }), { intervals: false }));
      tally.ms = performance.now() - start;
      reportSurpriseTally(`Power, CPI and TLT at a correlation of about −${rho}`, tally);
      expect(tally.runs).toBe(POWER_RUNS);
    }, SIMULATION_TIMEOUT);
  }
});
