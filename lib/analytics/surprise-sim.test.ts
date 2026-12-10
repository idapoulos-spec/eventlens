import { describe, expect, it } from "vitest";
import { minimumDesign, REAL_DESIGN, simEvents, SURPRISE_SIM } from "./surprise-sim";
import { leverages, SURPRISE } from "./surprise-stats";

// The null simulations' worlds (surprise-sim.ts) behave as docs/prereg/surprise-study.md describes
// them. Checked on their own development seeds (9,289,100 on), from the worlds' returns alone: no
// verdict or rate of the scoring is looked at here.

const corr = (x: number[], y: number[]) => {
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
  return sxy / Math.sqrt(sxx * syy);
};

describe("the simulated worlds", () => {
  it("hold every event of the real design once, with its surprise, and β̂ near the true β", () => {
    const events = simEvents(REAL_DESIGN, 9_289_100);
    for (const series of ["cpi", "payrolls"] as const) {
      expect(events.filter((e) => e.series === series).map((e) => e.surprise)).toEqual(REAL_DESIGN[series]);
    }
    const qqq = events.filter((e) => e.series === "cpi").map((e) => e.betas.QQQ);
    const kre = events.filter((e) => e.series === "payrolls").map((e) => e.betas.KRE);
    expect(qqq.every((b) => Math.abs(b - SURPRISE_SIM.qqq.beta) < 0.2)).toBe(true);
    expect(kre.every((b) => Math.abs(b - SURPRISE_SIM.kre.beta) < 0.3)).toBe(true);
  });

  it("make release mornings noisier as the surprise grows, with no link unless one is set", () => {
    const big: number[] = [];
    const small: number[] = [];
    const x: number[] = [];
    const y: number[] = [];
    for (let s = 0; s < 200; s++) {
      for (const e of simEvents(REAL_DESIGN, 9_289_200 + s).filter((q) => q.series === "payrolls")) {
        (Math.abs(e.surprise) > 90 ? big : small).push(e.returns.SPY ** 2);
        x.push(e.surprise);
        y.push(e.returns.TLT);
      }
    }
    const mean = (v: number[]) => v.reduce((a, q) => a + q, 0) / v.length;
    expect(mean(big)).toBeGreaterThan(1.5 * mean(small));
    expect(Math.abs(corr(x, y))).toBeLessThan(0.05);
  });

  it("give a set link about its correlation, and carry SPY's to QQQ only through β", () => {
    const x: number[] = [];
    const tlt: number[] = [];
    const qqq: number[] = [];
    const adjusted: number[] = [];
    for (let s = 0; s < 300; s++) {
      for (const e of simEvents(REAL_DESIGN, 9_289_500 + s, { cpiTLT: -0.5, cpiSPY: -0.4 }).filter((q) => q.series === "cpi")) {
        x.push(e.surprise);
        tlt.push(e.returns.TLT);
        qqq.push(e.returns.QQQ);
        adjusted.push(e.returns.QQQ - e.betas.QQQ * e.returns.SPY);
      }
    }
    expect(corr(x, tlt)).toBeGreaterThan(-0.6);
    expect(corr(x, tlt)).toBeLessThan(-0.35);
    expect(corr(x, qqq)).toBeLessThan(-0.25);
    expect(Math.abs(corr(x, adjusted))).toBeLessThan(0.05);
  });

  it("draw a minimum-sample design that meets the minimum sample", () => {
    for (let s = 0; s < 50; s++) {
      const d = minimumDesign(25, 9_289_900 + s);
      for (const x of [d.cpi, d.payrolls]) {
        expect(x).toHaveLength(25);
        expect(x.filter((v) => v > 0).length).toBeGreaterThanOrEqual(SURPRISE.minEachSign);
        expect(x.filter((v) => v < 0).length).toBeGreaterThanOrEqual(SURPRISE.minEachSign);
        expect(Math.max(...leverages(x))).toBeLessThanOrEqual(SURPRISE.maxLeverage);
      }
    }
  });
});
