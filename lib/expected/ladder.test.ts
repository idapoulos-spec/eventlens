import { describe, expect, it } from "vitest";
import { coverageOf, CPI_TICK, enoughCoverage, isTradingHour } from "./cpi";
import { Outcome, type OutcomeCandle } from "./engine";
import { nonIncreasing, plainRepair, quoteWidth, weightedRepair } from "./isotonic";
import { ladderAt, ladderValue, mapLadder, mapRung, outOfOrder, type LadderContract } from "./ladder";
import { closeBeforeRelease } from "./releases";

const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 8, 1, 14);
const h = (n: number) => T0 + n * HOUR;

/** A contract as Kalshi words it today. */
const contract = (strike: string, over: Partial<LadderContract> = {}): LadderContract => ({
  ticker: `KXCPI-26OCT-T${strike}`,
  event_ticker: "KXCPI-26OCT",
  yes_sub_title: `Above ${strike}%`,
  title: `Will CPI rise more than ${strike}% in October 2026?`,
  rules_primary: `If the Consumer Price Index (CPI) increases by more than ${strike}% (single-decimal) in October 2026, then the market resolves to Yes.`,
  floor_strike: Number(strike),
  strike_type: "greater",
  ...over,
});

function rung(strike: number, candles: OutcomeCandle[], over: Partial<Outcome["history"]> = {}): Outcome {
  return new Outcome({ ticker: `KXCPI-26OCT-T${strike}`, value: strike, openTime: h(-1000), closeTime: h(1000), candles, covered: [{ from: h(-1000), to: h(1000) }], seed: null, ...over });
}
const book = (p: number, spread = 0.02, t = h(0)): OutcomeCandle => ({ endTs: t, bid: p - spread / 2, ask: p + spread / 2 });

describe("mapRung", () => {
  it("reads a strike that every source states", () => {
    expect(mapRung(contract("0.3"))).toEqual({ ok: true, outcome: { ticker: "KXCPI-26OCT-T0.3", label: "Above 0.3%", value: 0.3, mappedBy: "strike_and_label", suffix: "agrees" } });
    expect(mapRung(contract("-0.1"))).toMatchObject({ ok: true, outcome: { value: -0.1, suffix: "agrees" } });
    expect(mapRung(contract("0.0", { floor_strike: 0 }))).toMatchObject({ ok: true, outcome: { value: 0 } });
  });

  it("reads contracts from before Kalshi's structured strikes", () => {
    const old = contract("0.6", {
      ticker: "CPI-21JUN-T0.6",
      event_ticker: "CPI-21JUN",
      title: "Will the Consumer Price Index (CPI) increase more than 0.6%?",
      rules_primary: "If the CPI increases by more than || percent ||% in June, then the market resolves to Yes.",
      floor_strike: null,
      strike_type: undefined,
    });
    expect(mapRung(old)).toMatchObject({ ok: true, outcome: { value: 0.6, mappedBy: "label_title_rules" } });
    expect(mapRung({ ...old, rules_primary: "If the CPI increases by more than 0.6 percent% in June 2021, then the market resolves to Yes." })).toMatchObject({ ok: true });
    expect(mapRung({ ...old, title: "Will inflation be above 0.6% in June?" })).toMatchObject({ ok: true });
  });

  it("never guesses", () => {
    const reason = (over: Partial<LadderContract>) => {
      const r = mapRung(contract("0.3", over));
      return r.ok ? null : r.outcome.reason;
    };
    expect(reason({ yes_sub_title: "Exactly 0.3%" })).toBe("label_unreadable");
    expect(reason({ strike_type: "between" })).toBe("strike_unreadable");
    expect(reason({ floor_strike: 0.4 })).toBe("strike_disagrees");
    expect(reason({ title: "Will CPI rise more than 0.4% in October 2026?" })).toBe("title_contradicts");
    expect(reason({ rules_primary: "If the CPI increases by more than 0.4% in October 2026, then Yes." })).toBe("rules_contradict");
    expect(reason({ floor_strike: null, title: "CPI?", rules_primary: null })).toBe("unconfirmed_without_strike");
  });
});

describe("mapLadder", () => {
  it("sorts the strikes, lowest first", () => {
    expect(mapLadder([contract("0.3"), contract("-0.1"), contract("0.2")]).outcomes.map((o) => o.value)).toEqual([-0.1, 0.2, 0.3]);
  });
  it("has no outcomes when any strike can't be read, two match, or none are listed", () => {
    expect(mapLadder([contract("0.3"), contract("0.4", { yes_sub_title: "?" })])).toMatchObject({ outcomes: [], unmapped: [{ reason: "label_unreadable" }] });
    expect(mapLadder([contract("0.3"), contract("0.3", { ticker: "X" })]).unmapped.map((u) => u.reason)).toEqual(["duplicate_value", "duplicate_value"]);
    expect(mapLadder([])).toMatchObject({ problem: "no_outcomes" });
  });
});

describe("ladderValue", () => {
  // The chance of each reported value, and the same thing worked out directly.
  const direct = (dist: [number, number][]) => dist.reduce((s, [v, p]) => s + v * p, 0);
  const above = (dist: [number, number][], s: number) => dist.reduce((t, [v, p]) => t + (v > s + 1e-9 ? p : 0), 0);

  it("is the mean of what's reported, when the strikes reach both ends", () => {
    const dist: [number, number][] = [[0.1, 0.1], [0.2, 0.3], [0.3, 0.4], [0.4, 0.15], [0.5, 0.05]];
    const strikes = [0.1, 0.2, 0.3, 0.4];
    expect(ladderValue(strikes, strikes.map((s) => above(dist, s)), CPI_TICK)).toBeCloseTo(direct(dist), 12);
  });

  it("counts a result past either end as that end", () => {
    const dist: [number, number][] = [[-0.5, 0.2], [0.2, 0.5], [0.9, 0.3]];
    const strikes = [0, 0.1, 0.2, 0.3];
    const clamped: [number, number][] = [[0, 0.2], [0.2, 0.5], [0.4, 0.3]];
    expect(ladderValue(strikes, strikes.map((s) => above(dist, s)), CPI_TICK)).toBeCloseTo(direct(clamped), 12);
  });

  it("puts a missing strike on a straight line between its neighbors", () => {
    expect(ladderValue([0, 0.2], [0.8, 0.4], CPI_TICK)).toBeCloseTo(ladderValue([0, 0.1, 0.2], [0.8, 0.6, 0.4], CPI_TICK), 12);
    expect(ladderValue([0, 0.3], [0.9, 0.3], CPI_TICK)).toBeCloseTo(ladderValue([0, 0.1, 0.2, 0.3], [0.9, 0.7, 0.5, 0.3], CPI_TICK), 12);
  });
});

describe("ladderAt", () => {
  const value = (outcomes: Outcome[], t = h(0)) => ladderAt(outcomes, [t], CPI_TICK)[0];

  it("adds up each strike's chance", () => {
    const m = value([rung(0.3, [book(0.2)]), rung(0.1, [book(0.9)]), rung(0.2, [book(0.6)])]);
    expect(m.value).toBeCloseTo(0.1 + 0.1 * (0.9 + 0.6 + 0.2), 12);
    expect(m).toMatchObject({ missing: null, sumP: null, openSet: ["KXCPI-26OCT-T0.1", "KXCPI-26OCT-T0.2", "KXCPI-26OCT-T0.3"] });
  });

  it("has no value out of order by more than 5¢, and takes exactly 5¢", () => {
    expect(value([rung(0.1, [book(0.5)]), rung(0.2, [book(0.56)])])).toMatchObject({ value: null, missing: "out_of_order" });
    expect(value([rung(0.1, [book(0.5)]), rung(0.2, [book(0.55)])]).value).not.toBeNull();
    expect(outOfOrder([0.9, 0.5, 0.2])).toBe(false);
  });

  it("counts a silent strike as 0 if it was last at 5¢ or less, as 1 at 95¢ or more, and as missing between", () => {
    const silentAt = (p: number) => value([rung(0.1, [book(p, 0.02, h(-400))]), rung(0.2, [book(0.02)])]);
    expect(silentAt(0.97).value).toBeCloseTo(0.1 + 0.1 * (1 + 0.02), 12);
    expect(silentAt(0.5)).toMatchObject({ value: null, missing: "stale_quote" });
    expect(silentAt(0.04).value).toBeCloseTo(0.1 + 0.1 * (0 + 0.02), 12);
  });

  it("stops at the first close and before any strike opens", () => {
    const outcomes = [rung(0.1, [book(0.5)], { closeTime: h(5) }), rung(0.2, [book(0.4)])];
    expect(value(outcomes, h(5))).toMatchObject({ value: null, missing: "after_close" });
    expect(value([rung(0.1, [book(0.5)], { openTime: h(1) })], h(0))).toMatchObject({ missing: "not_open" });
  });

  it("uses only the strikes open at the time", () => {
    const m = value([rung(0.1, [book(0.5)]), rung(0.2, [book(0.4)], { openTime: h(1) })]);
    expect(m.openSet).toEqual(["KXCPI-26OCT-T0.1"]);
    expect(m.value).toBeCloseTo(0.1 + 0.1 * 0.5, 12);
  });
});

describe("isotonic repair", () => {
  it("leaves ordered chances alone and pools the rest", () => {
    expect(nonIncreasing([0.9, 0.5, 0.2])).toEqual([0.9, 0.5, 0.2]);
    expect(nonIncreasing([0.5, 0.7, 0.2]).map((x) => Number(x.toFixed(6)))).toEqual([0.6, 0.6, 0.2]);
    expect(nonIncreasing([0.1, 0.2, 0.9]).map((x) => Number(x.toFixed(6)))).toEqual([0.4, 0.4, 0.4]);
    expect(nonIncreasing([0.5, 0.8], [3, 1]).map((x) => Number(x.toFixed(6)))).toEqual([0.575, 0.575]);
  });

  it("is the closest ordered sequence (checked against a grid)", () => {
    const p = [0.4, 0.7, 0.3, 0.5];
    const w = [1, 2, 1, 4];
    const cost = (q: number[]) => q.reduce((s, x, i) => s + w[i] * (x - p[i]) ** 2, 0);
    const best = cost(nonIncreasing(p, w));
    const grid = Array.from({ length: 41 }, (_, i) => i / 40);
    for (const a of grid) for (const b of grid) if (b <= a) for (const c of grid) if (c <= b) for (const d of grid) if (d <= c) expect(cost([a, b, c, d])).toBeGreaterThanOrEqual(best - 1e-12);
  });

  it("never changes the expected value with equal weights on even strikes, so only weights repair it", () => {
    const strikes = [0, 0.1, 0.2, 0.3];
    const p = [0.5, 0.7, 0.2, 0.4];
    expect(ladderValue(strikes, plainRepair(p), CPI_TICK)).toBeCloseTo(ladderValue(strikes, p, CPI_TICK), 12);
    expect(ladderValue(strikes, nonIncreasing(p, [1, 5, 1, 5]), CPI_TICK)).not.toBeCloseTo(ladderValue(strikes, p, CPI_TICK), 3);
  });

  it("weighs each strike by how tight its quote is", () => {
    const tight = rung(0.1, [book(0.5, 0.02)]);
    const wide = rung(0.2, [book(0.8, 0.2)]);
    expect(quoteWidth(tight, h(0))).toBeCloseTo(0.02, 12);
    expect(quoteWidth(rung(0.1, [{ endTs: h(0), bid: null, ask: 0.3 }]), h(0))).toBeCloseTo(0.3, 12);
    expect(quoteWidth(rung(0.1, [{ endTs: h(0), bid: 0.7, ask: null }]), h(0))).toBeCloseTo(0.3, 12);
    expect(quoteWidth(rung(0.1, []), h(0))).toBe(0.05);
    expect(quoteWidth(rung(0.1, [book(0.5, 0)]), h(0))).toBe(0.01);
    // 10 times tighter counts 10 times as much: (0.5·10 + 0.8·1) / 11.
    expect(weightedRepair([0.5, 0.8], [tight, wide], h(0))[0]).toBeCloseTo(5.8 / 11, 12);
    expect(ladderAt([tight, wide], [h(0)], CPI_TICK, weightedRepair)[0].value).toBeCloseTo(0.1 + 0.2 * (5.8 / 11), 12);
  });
});

describe("closeBeforeRelease", () => {
  it("never reaches past 8:30 AM New York time on release day, in winter or summer", () => {
    expect(closeBeforeRelease("KXCPI-26NOV", Date.parse("2026-12-10T13:29:00Z"))).toBe(Date.parse("2026-12-10T13:29:00Z"));
    expect(closeBeforeRelease("KXCPI-26NOV", Date.parse("2026-12-10T16:00:00Z"))).toBe(Date.parse("2026-12-10T13:30:00Z"));
    expect(closeBeforeRelease("KXCPI-27JUN", Date.parse("2027-07-15T15:00:00Z"))).toBe(Date.parse("2027-07-14T12:30:00Z"));
  });
  it("caps an unlisted event's close at 8:30 only when it closes later that morning", () => {
    expect(closeBeforeRelease("KXCPI-28JAN", Date.parse("2028-02-11T15:00:00Z"))).toBe(Date.parse("2028-02-11T13:30:00Z"));
    expect(closeBeforeRelease("KXCPI-26SEP", Date.parse("2026-10-14T12:29:00Z"))).toBe(Date.parse("2026-10-14T12:29:00Z"));
    // Early events closed the evening before the release.
    expect(closeBeforeRelease("CPI-21SEP", Date.parse("2021-10-12T23:00:00Z"))).toBe(Date.parse("2021-10-12T23:00:00Z"));
  });
});

describe("coverageOf", () => {
  it("counts weekday hours from 10 AM to 4 PM New York time", () => {
    expect(isTradingHour(Date.parse("2026-11-30T15:00:00Z"))).toBe(true); // Monday 10 AM
    expect(isTradingHour(Date.parse("2026-11-30T21:00:00Z"))).toBe(true); // 4 PM
    expect(isTradingHour(Date.parse("2026-11-30T14:00:00Z"))).toBe(false); // 9 AM
    expect(isTradingHour(Date.parse("2026-11-29T16:00:00Z"))).toBe(false); // Sunday
  });

  it("measures the share since the event opened, over at most 90 days, and needs half", () => {
    const end = Date.parse("2026-12-04T22:00:00Z");
    const marks = Array.from({ length: 200 * 24 }, (_, i) => ({ t: end - (200 * 24 - i) * HOUR, value: i % 2 ? 1 : null }));
    const all = coverageOf(marks, -Infinity, end);
    expect(all.hours).toBeLessThanOrEqual(65 * 7);
    expect(all.hours).toBeGreaterThanOrEqual(63 * 7);
    expect(coverageOf(marks, end - 7 * 24 * HOUR, end).hours).toBe(35);
    expect(enoughCoverage({ valid: 5, hours: 10 })).toBe(true);
    expect(enoughCoverage({ valid: 4, hours: 10 })).toBe(false);
    expect(enoughCoverage({ valid: 0, hours: 0 })).toBe(false);
  });
});
