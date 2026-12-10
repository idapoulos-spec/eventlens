import { describe, expect, it } from "vitest";
import { addSurpriseScore, emptySurpriseTally, REAL_DESIGN, reportSurpriseTally, simEvents, SURPRISE_BARS } from "./surprise-sim";
import { scoreSurpriseStudy, SURPRISE } from "./surprise-stats";

// The surprise study's null simulation N3 (docs/prereg/surprise-study.md, fixed before this file
// first ran; it runs once, and CI's run on the prereg commit is the run of record): the market
// moves with the surprise (SPY and TLT at a correlation of about 0.4 on both series), and QQQ and KRE
// move only through their β to SPY. So the raw tests have links and the two adjusted tests are
// null: this checks that β̂'s estimation error doesn't produce false adjusted findings.

const SIMULATION_TIMEOUT = 2_400_000;
const RUNS = 20_000;
const NULLS = ["cpi:QQQ-adjusted", "payrolls:KRE-adjusted"];

describe("the surprise study when the market moves and the sectors only follow it", () => {
  it("N3, the real design: the adjusted tests within the bars", () => {
    const start = performance.now();
    const tally = emptySurpriseTally(NULLS);
    const links = { cpiSPY: -0.4, cpiTLT: -0.4, payrollsSPY: 0.4, payrollsTLT: -0.4 };
    for (let r = 0; r < RUNS; r++) addSurpriseScore(tally, scoreSurpriseStudy(simEvents(REAL_DESIGN, 9_500_000 + r, links), { intervals: false }));
    tally.ms = performance.now() - start;
    reportSurpriseTally("N3, the real design, SPY and TLT linked (about 0.4), QQQ and KRE only through β", tally);
    for (const id of SURPRISE.tests.map((t) => t.id)) expect(tally.tests[id].notEnough).toBe(0);
    for (const id of NULLS) expect.soft(tally.tests[id].someOrBetter / tally.runs, `${id}: false "Some evidence" or better`).toBeLessThanOrEqual(SURPRISE_BARS.directional);
    expect.soft(tally.anyClear / tally.runs, 'any false "Clear link" among the adjusted tests').toBeLessThanOrEqual(SURPRISE_BARS.family);
  }, SIMULATION_TIMEOUT);
});
