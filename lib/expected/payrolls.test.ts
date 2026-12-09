import { describe, expect, it } from "vitest";
import { CPI_TICK } from "./cpi";
import { Outcome, type OutcomeCandle } from "./engine";
import { nonIncreasing, plainRepair } from "./isotonic";
import { currentLadder, ladderAt, ladderValue } from "./ladder";
import { enoughPayrollsCoverage, JUMP_RULES, mapPayrolls, mapPayrollsRung, PAYROLLS_CHOICES, PAYROLLS_TICK, payrollsBuckets, payrollsCoverage, repeatEndGaps, reportedThousands, type PayrollsContract } from "./payrolls";
import { closeBeforeRelease } from "./releases";
import { CPI_MONTHLY, FED_DECISION, isFedDecision, ladderKindOf, PAYROLLS_MONTHLY, supportedEvent } from "./series";
import { eventVariable, openingResolution, settingsOf } from "./variable";

/** A market as Kalshi words it today (KXPAYROLLS-26NOV-T200000). */
const today = (strike: number, over: Partial<PayrollsContract> = {}): PayrollsContract => ({
  ticker: `KXPAYROLLS-26NOV-T${strike}`,
  event_ticker: "KXPAYROLLS-26NOV",
  yes_sub_title: `Above ${strike.toLocaleString("en-US")}`,
  title: `Will above ${strike} jobs be added in November 2026?`,
  rules_primary: `If the increase in total non-farm payroll employment is above ${strike} as reported by the Bureau of Labor Statistics Monthly Employment Situation Report for the month of November 2026, then the market resolves to Yes.`,
  floor_strike: strike,
  strike_type: "greater",
  ...over,
});

describe("mapPayrollsRung", () => {
  const value = (c: PayrollsContract) => {
    const r = mapPayrollsRung(c);
    return r.ok ? r.outcome.value : r.outcome.reason;
  };

  it("reads today's markets in thousands", () => {
    expect(mapPayrollsRung(today(200000))).toEqual({
      ok: true,
      outcome: { ticker: "KXPAYROLLS-26NOV-T200000", label: "Above 200,000", value: 200, mappedBy: "strike_and_label", suffix: "agrees" },
    });
    expect(value(today(-25000))).toBe(-25);
    expect(value(today(0))).toBe(0);
  });

  it("reads early 2024's “or above”: at least X, which Kalshi states as above X − 1", () => {
    // PROLLS-24JAN and PAYROLLS-24FEB, as Kalshi lists them.
    const atLeast = (label: string, strike: number) =>
      today(strike, { ticker: `PROLLS-24JAN-T${strike}`, event_ticker: "PROLLS-24JAN", yes_sub_title: label, title: `Will above ${strike} jobs be added in January 2024?` });
    expect(value(atLeast("100,000 or above", 99999))).toBe(99);
    expect(value(atLeast("0 or above", -1))).toBe(-1);
    expect(value(atLeast("-100,000 or above", -100001))).toBe(-101);
    expect(mapPayrollsRung(atLeast("100,000 or above", 99999))).toMatchObject({ ok: true, outcome: { suffix: "agrees" } });
  });

  it("reads 2023's bare labels, and 25JAN's strike without a floor_strike", () => {
    expect(value(today(100000, { ticker: "PROLLS-23MAR-T100000", yes_sub_title: "100,000" }))).toBe(100);
    expect(value(today(-100000, { ticker: "PROLLS-23DEC-T-100000", event_ticker: "PROLLS-23DECB", yes_sub_title: "-100,000" }))).toBe(-100);
    const jan = today(256000, { ticker: "KXPAYROLLS-25JAN-T256000", floor_strike: undefined, strike_type: undefined });
    expect(mapPayrollsRung(jan)).toMatchObject({ ok: true, outcome: { value: 256, mappedBy: "label_title_rules" } });
  });

  it("never guesses", () => {
    expect(value(today(200000, { yes_sub_title: "Exactly 200,000" }))).toBe("label_unreadable");
    expect(value(today(200000, { yes_sub_title: "Above 200,000%" }))).toBe("label_unreadable");
    expect(value(today(200000, { strike_type: "between" }))).toBe("strike_unreadable");
    expect(value(today(200000, { floor_strike: 199999 }))).toBe("strike_disagrees");
    // "100,000 or above" is above 99,999, not above 100,000.
    expect(value(today(100000, { yes_sub_title: "100,000 or above" }))).toBe("strike_disagrees");
    expect(value(today(200000, { title: "Will above 150000 jobs be added in November 2026?" }))).toBe("title_contradicts");
    expect(value(today(200000, { rules_primary: "If the increase in total non-farm payroll employment is above 150000 as reported by BLS" }))).toBe("rules_contradict");
    expect(value(today(200000, { floor_strike: null, title: "Jobs?", rules_primary: null }))).toBe("unconfirmed_without_strike");
  });

  it("maps a whole event lowest first, or nothing", () => {
    expect(mapPayrolls([today(50000), today(-25000), today(0)]).outcomes.map((o) => o.value)).toEqual([-25, 0, 50]);
    expect(mapPayrolls([today(50000), today(0, { yes_sub_title: "?" })])).toMatchObject({ outcomes: [], unmapped: [{ reason: "label_unreadable" }] });
  });
});

describe("repeatEndGaps", () => {
  it("repeats the gap next to each end", () => {
    // KXPAYROLLS-26SEP: −25, 0, 10, …, 100, 125.
    expect(repeatEndGaps([-25, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 125])).toEqual({ below: 25, above: 25 });
    // KXPAYROLLS-25AUG: −100, 0, 25, 50, 75, 100, 150, …, 300.
    expect(repeatEndGaps([-100, 0, 25, 50, 75, 100, 150, 200, 250, 300])).toEqual({ below: 100, above: 50 });
  });

  it("isn't shrunk by a strike added at last month's number", () => {
    // PAYROLLS-24APR's top: …, 275, 300, 303.
    expect(repeatEndGaps([-100, 0, 100, 150, 200, 225, 250, 275, 300, 303])?.above).toBe(25);
    // PAYROLLS-24OCT's top: …, 200, 250, 254.
    expect(repeatEndGaps([-50, 0, 50, 100, 150, 200, 250, 254])?.above).toBe(50);
  });

  it("needs two strikes", () => {
    expect(repeatEndGaps([0, 50])).toEqual({ below: 50, above: 50 });
    expect(repeatEndGaps([0])).toBeNull();
  });
});

describe("the jobs ladder's expected value", () => {
  // The chance of each reported number (thousands), and the mean worked out directly.
  const direct = (dist: [number, number][]) => dist.reduce((s, [v, p]) => s + v * p, 0);
  const above = (dist: [number, number][], s: number) => dist.reduce((t, [v, p]) => t + (v > s ? p : 0), 0);
  const value = (strikes: number[], p: number[]) => ladderValue(strikes, p, PAYROLLS_TICK, repeatEndGaps(strikes)!);

  it("is the mean when every number is spread evenly over its gap's whole thousands", () => {
    const strikes = [0, 10, 30];
    // Both ends repeat the wider of the two gaps, 20: (−20, 0] below and (30, 50] above.
    const even = (from: number, to: number, p: number): [number, number][] => Array.from({ length: to - from }, (_, k) => [from + k + 1, p / (to - from)]);
    const dist = [...even(-20, 0, 0.1), ...even(0, 10, 0.2), ...even(10, 30, 0.4), ...even(30, 50, 0.3)];
    expect(value(strikes, strikes.map((s) => above(dist, s)))).toBeCloseTo(direct(dist), 12);
  });

  it("counts a number past an end at the middle of one more step like the last", () => {
    expect(value([0, 25, 50], [1, 1, 1])).toBeCloseTo(50 + 13, 12);
    expect(value([0, 25, 50], [0, 0, 0])).toBeCloseTo(0 - 12, 12);
  });

  it("is the same as its ranges' chances times their middles", () => {
    const strikes = [-25, 0, 10, 20, 50, 125];
    const p = [0.97, 0.9, 0.7, 0.55, 0.2, 0.04];
    const buckets = payrollsBuckets(strikes, p, repeatEndGaps(strikes)!);
    expect(buckets.reduce((s, b) => s + b.chance, 0)).toBeCloseTo(1, 12);
    expect(buckets.reduce((s, b) => s + b.chance * b.countsAs, 0)).toBeCloseTo(value(strikes, p), 12);
    expect(buckets[0]).toMatchObject({ above: null, upTo: -25, countsAs: -37 });
    expect(buckets.at(-1)).toMatchObject({ above: 125, upTo: null, countsAs: 125 + 38 });
  });

  it("is CPI's value when every gap is one tick", () => {
    const strikes = [0.1, 0.2, 0.3, 0.4];
    const p = [0.9, 0.6, 0.3, 0.1];
    expect(ladderValue(strikes, p, CPI_TICK, { below: CPI_TICK, above: CPI_TICK })).toBeCloseTo(ladderValue(strikes, p, CPI_TICK), 12);
  });

  it("changes under plain repair now that the gaps are uneven", () => {
    // Pooling the middle two moves chance from a strike worth 10 thousand per unit to one worth 55.
    const strikes = [0, 10, 20, 120];
    const p = [0.8, 0.5, 0.6, 0.1];
    expect(plainRepair(p)).toEqual(nonIncreasing(p));
    expect(Math.abs(value(strikes, plainRepair(p)) - value(strikes, p))).toBeGreaterThan(1);
    // On even gaps (and ends), it doesn't.
    const even = [0, 25, 50, 75];
    expect(value(even, plainRepair(p))).toBeCloseTo(value(even, p), 12);
  });
});

describe("ladderAt with the jobs ends", () => {
  const HOUR = 60 * 60 * 1000;
  const T0 = Date.UTC(2026, 8, 1, 14);
  const book = (p: number): OutcomeCandle => ({ endTs: T0, bid: p - 0.01, ask: p + 0.01 });
  const rung = (strike: number, p: number) =>
    new Outcome({ ticker: `KXPAYROLLS-26SEP-T${strike * 1000}`, value: strike, openTime: T0 - 1000 * HOUR, closeTime: T0 + 1000 * HOUR, candles: [book(p)], covered: [{ from: -8e15, to: 8e15 }], seed: null });

  it("uses the open strikes' end gaps, and has no value with one strike open", () => {
    const m = ladderAt([rung(0, 0.9), rung(25, 0.5), rung(50, 0.1)], [T0], PAYROLLS_TICK, undefined, repeatEndGaps)[0];
    expect(m.value).toBeCloseTo(ladderValue([0, 25, 50], [0.9, 0.5, 0.1], PAYROLLS_TICK, { below: 25, above: 25 }), 12);
    expect(ladderAt([rung(0, 0.9)], [T0], PAYROLLS_TICK, undefined, repeatEndGaps)[0]).toMatchObject({ value: null, missing: "too_few_strikes" });
    // CPI's rule, for the sensitivity check: past the ends counts as the end.
    expect(ladderAt([rung(0, 0.9), rung(25, 0.5), rung(50, 0.1)], [T0], PAYROLLS_TICK)[0].value).toBeCloseTo(ladderValue([0, 25, 50], [0.9, 0.5, 0.1], PAYROLLS_TICK), 12);
  });
});

describe("hours with no quote at all (added on 2026-12-07, after the results)", () => {
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const T0 = Date.UTC(2026, 8, 1, 14);
  const strike = (value: number, candles: OutcomeCandle[]) =>
    new Outcome({ ticker: `KXPAYROLLS-26SEP-T${value * 1000}`, value, openTime: T0 - 1000 * HOUR, closeTime: T0 + 1000 * HOUR, candles, covered: [{ from: -8e15, to: 8e15 }], seed: null });
  /** Quoted in the hour: its chance comes from the book. */
  const quoted = (value: number, p: number) => strike(value, [{ endTs: T0, bid: p - 0.01, ask: p + 0.01 }]);
  /** Never quoted: counts as 0. */
  const never = (value: number) => strike(value, []);
  /** Last quoted 8 days ago at 97¢: counts as 1. */
  const certain = (value: number) => strike(value, [{ endTs: T0 - 8 * DAY, bid: 0.96, ask: 0.98 }]);
  const at = (outcomes: Outcome[], needsQuote: boolean) => ladderAt(outcomes, [T0], PAYROLLS_TICK, undefined, repeatEndGaps, needsQuote)[0];

  it("have no value when every chance comes from the rules for strikes without a quote", () => {
    expect(at([never(0), never(25), never(50)], true)).toMatchObject({ value: null, missing: "no_quote" });
    expect(at([certain(0), never(25), never(50)], true)).toMatchObject({ value: null, missing: "no_quote" });
  });

  it("keep their value when any one strike is quoted", () => {
    const m = at([quoted(0, 0.9), never(25), never(50)], true);
    expect(m.missing).toBeNull();
    expect(m.value).toBeCloseTo(ladderValue([0, 25, 50], [0.9, 0, 0], PAYROLLS_TICK, { below: 25, above: 25 }), 12);
  });

  it("are left alone without the rule, as for CPI", () => {
    // Every chance 0: certain to be at or below the lowest strike, half a step below it.
    expect(at([never(0), never(25), never(50)], false)).toMatchObject({ value: -12, missing: null });
    expect(ladderAt([never(0), never(25), never(50)], [T0], PAYROLLS_TICK)[0]).toMatchObject({ value: 0, missing: null });
  });

  it("apply to the live books the same way", () => {
    const outcomes = [never(0), never(25), never(50)];
    const empty = new Map<string, { bid: number | null; ask: number | null }>(outcomes.map((o) => [o.history.ticker, { bid: null, ask: null }]));
    expect(currentLadder(outcomes, empty, T0, PAYROLLS_TICK, repeatEndGaps, true).now).toMatchObject({ value: null, missing: "no_quote" });
    expect(currentLadder(outcomes, empty, T0, PAYROLLS_TICK, repeatEndGaps).now).toMatchObject({ value: -12, missing: null });
    const one = new Map(empty).set(outcomes[0].history.ticker, { bid: 0.89, ask: 0.91 });
    expect(currentLadder(outcomes, one, T0, PAYROLLS_TICK, repeatEndGaps, true).now.missing).toBeNull();
  });

  it("are among the measured choices", () => expect(PAYROLLS_CHOICES.noQuote).toBe(true));
});

describe("the release guard on jobs events", () => {
  it("ends KXPAYROLLS-26JAN at 8:30 AM: Kalshi closed it at 10:00, after the delayed release", () => {
    expect(closeBeforeRelease("KXPAYROLLS-26JAN", Date.parse("2026-02-11T15:00:00Z"))).toBe(Date.parse("2026-02-11T13:30:00Z"));
  });
  it("leaves the usual 8:25 and 8:29 AM closes alone, in winter and summer", () => {
    for (const close of ["2026-12-04T13:29:00Z", "2026-10-02T12:29:00Z", "2024-02-02T13:25:00Z", "2023-04-07T12:25:00Z", "2025-10-03T12:29:00Z"]) {
      expect(closeBeforeRelease("KXPAYROLLS-X", Date.parse(close))).toBe(Date.parse(close));
    }
  });
});

describe("the 2027 release dates", () => {
  it("end each event at 8:30 AM New York time on BLS's date, whatever Kalshi's close", () => {
    // BLS: July 2027's report on Aug 6, August's on Sep 3 (EDT), December 2026's on Jan 8 (EST).
    expect(closeBeforeRelease("KXPAYROLLS-27JUL", Date.parse("2027-08-06T15:00:00Z"))).toBe(Date.parse("2027-08-06T12:30:00Z"));
    expect(closeBeforeRelease("KXPAYROLLS-27AUG", Date.parse("2027-09-10T12:29:00Z"))).toBe(Date.parse("2027-09-03T12:30:00Z"));
    expect(closeBeforeRelease("KXPAYROLLS-26DEC", Date.parse("2027-01-08T13:29:00Z"))).toBe(Date.parse("2027-01-08T13:29:00Z"));
    expect(closeBeforeRelease("KXPAYROLLS-27NOV", Date.parse("2027-12-03T18:00:00Z"))).toBe(Date.parse("2027-12-03T13:30:00Z"));
  });
});

describe("the jobs series", () => {
  it("names every event Kalshi lists under KXPAYROLLS, and nothing else", () => {
    for (const t of ["KXPAYROLLS-26DEC", "PAYROLLS-24MAR", "PROLLS-23JUN", "PROLLS-23DECB"]) expect(supportedEvent(t), t).toBe(PAYROLLS_MONTHLY);
    for (const t of ["KXPAYROLLS-26DEC-T50000", "KXPROLLS-23JAN", "KXUSNFP-26MAY08", "PAYROLLS-24MARB", "KXPAYROLLS", "XPAYROLLS-26DEC"]) expect(supportedEvent(t), t).toBeNull();
    expect(isFedDecision("KXPAYROLLS-26DEC")).toBe(false);
  });

  it("is a ladder with its own rules, while CPI's entry stays as it was", () => {
    expect(PAYROLLS_MONTHLY).toMatchObject({ ladder: true, ladderKind: "payrolls" });
    expect(ladderKindOf(PAYROLLS_MONTHLY)).toBe("payrolls");
    expect(CPI_MONTHLY.ladder).toBe(true);
    expect("ladderKind" in CPI_MONTHLY).toBe(false);
    expect(ladderKindOf(CPI_MONTHLY)).toBe("cpi");
    expect(ladderKindOf(FED_DECISION)).toBeNull();
  });

  it("opens Research on daily results, at the measured jump sizes", () => {
    const v = eventVariable({ unit: "thousand jobs", label: "the expected monthly jobs number", ladder: { kind: "payrolls", excluded: null, chances: null } });
    expect(openingResolution(v)).toBe("daily");
    expect(v.defaultThreshold).toEqual({ hourly: 2, daily: 20 });
    expect(v.thresholds).toEqual(expect.arrayContaining([...new Set([...JUMP_RULES.hourly, ...JUMP_RULES.daily])]));
    expect(v.csv).toEqual({ value: "kalshi_expected_k_jobs", change: "expected_change_k_jobs" });
    expect(v.text.perUnit).toBe("each 1,000-job rise in the expected monthly jobs number");
    expect(settingsOf(v)).toMatchObject({ size: { scale: 10 }, jump: { divisor: 1, unit: "thousand jobs" } });
    expect(settingsOf(v)!.rareJumps!.daily).toContain("the median event has just one");
  });
});

describe("coverage and the reported number", () => {
  it("needs half the trading hours, as CPI does", () => {
    expect(enoughPayrollsCoverage({ valid: 224, hours: 448 })).toBe(true);
    expect(enoughPayrollsCoverage({ valid: 223, hours: 448 })).toBe(false);
    const end = Date.parse("2026-12-04T13:29:00Z");
    const marks = Array.from({ length: 200 * 24 }, (_, i) => ({ t: Math.floor(end / 3600e3) * 3600e3 - (200 * 24 - i) * 3600e3, value: 1 }));
    expect(payrollsCoverage(marks, -Infinity, end).hours).toBeLessThanOrEqual(65 * 7);
  });

  it("reads Kalshi's expiration values in thousands", () => {
    expect(reportedThousands("57,000")).toBe(57);
    expect(reportedThousands("162000")).toBe(162);
    expect(reportedThousands("-23000")).toBe(-23);
    expect(reportedThousands("-92,000")).toBe(-92);
    expect(reportedThousands("")).toBeNull();
    expect(reportedThousands("57,500")).toBeNull();
    expect(reportedThousands(null)).toBeNull();
  });
});

describe("the measured choices", () => {
  it("are among the sizes the rules allowed", () => {
    expect(JUMP_RULES.hourly).toContain(PAYROLLS_CHOICES.jumps.hourly);
    expect(JUMP_RULES.daily).toContain(PAYROLLS_CHOICES.jumps.daily);
    expect(PAYROLLS_CHOICES.outOfOrder).toBe("drop");
  });
});
