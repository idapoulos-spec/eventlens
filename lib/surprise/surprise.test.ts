// Each event's surprise (docs/prereg/surprise-study.md): the release read from Kalshi's close, the
// staleness cap, the reported number, and the expected value at the last valid hour. The expected
// value must be exactly the page's (page equivalence), and nothing after its mark may change it (leak test).

import { describe, expect, it, vi } from "vitest";
import type { OutcomeCandle } from "@/lib/expected/engine";
import type { loadEventAnalysis as LoadEventAnalysis } from "@/lib/expected/load";
import type { LadderKind } from "@/lib/expected/series";
import type { StoredHistory, StoredOutcome } from "@/lib/expected/store";
import { CPI_STRIKES, cpiMarkets, DAY_MS, HOUR_MS, PAYROLLS_STRIKES, payrollsMarkets, stubUpstreams } from "@/lib/expected/test-fixtures";
import type { RawMarket } from "@/lib/kalshi/types";
import { dollarsToMicros, microsToDollars } from "@/lib/store/units";
import { CPI_EVENTS, PAYROLLS_EVENTS } from "./events";
import { eventSurprise, exactReported, releaseOf, type SettledStrike } from "./surprise";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/store/db", () => ({ getAppSql: () => null }));

const NOW = Date.UTC(2026, 9, 20, 16, 40, 30);
const END = Date.UTC(2026, 9, 20, 16, 40);
const OPEN = END - 40 * DAY_MS;
const hours = (from: number, to: number) => Array.from({ length: Math.floor((to - from) / HOUR_MS) + 1 }, (_, i) => Math.floor(from / HOUR_MS) * HOUR_MS + i * HOUR_MS);

/** Two settled events: KXCPI-26SEP closing at 8:25 AM EDT on Wed Oct 14, 2026, and KXPAYROLLS-26SEP at 8:29 AM EDT on Fri Oct 2. */
const CASES: Record<LadderKind, { ticker: string; close: number; release: number; strikes: [number, number][]; markets: (status: string) => RawMarket[]; reported: number }> = {
  cpi: {
    ticker: "KXCPI-26SEP",
    close: Date.UTC(2026, 9, 14, 12, 25),
    release: Date.UTC(2026, 9, 14, 12, 30),
    strikes: CPI_STRIKES,
    markets: (status) => cpiMarkets("KXCPI-26SEP", { status, open: OPEN, close: Date.UTC(2026, 9, 14, 12, 25), reported: 0.3 }),
    reported: 30,
  },
  payrolls: {
    ticker: "KXPAYROLLS-26SEP",
    close: Date.UTC(2026, 9, 2, 12, 29),
    release: Date.UTC(2026, 9, 2, 12, 30),
    strikes: PAYROLLS_STRIKES,
    markets: (status) => payrollsMarkets("KXPAYROLLS-26SEP", { status, open: OPEN, close: Date.UTC(2026, 9, 2, 12, 29), reported: 57 }),
    reported: 57,
  },
};

/** A strike's chance at a time: its fixture chance, lowered by up to 0.9¢ in a 7-hour cycle so E differs from hour to hour; `disorder` puts the middle strike out of order. */
const chanceAt = (strikes: [number, number][], ticker: string, t: number, disorder: (t: number) => boolean): number => {
  const i = strikes.findIndex(([s]) => ticker.endsWith(`-T${strikes === CPI_STRIKES ? s.toFixed(1) : s * 1000}`));
  const middle = Math.floor(strikes.length / 2);
  if (disorder(t) && i === middle) return strikes[middle - 1][1] + 0.1;
  return strikes[i][1] - 0.0015 * ((t / HOUR_MS) % 7);
};

const bookFor = (kind: LadderKind, disorder: (t: number) => boolean) => (ticker: string, t: number): [number, number] => {
  const p = chanceAt(CASES[kind].strikes, ticker, t, disorder);
  return [p - 0.01, p + 0.01];
};

/** A price as the store keeps it: Kalshi's 4-decimal dollars, in integer micro-dollars. */
const asStored = (dollars: number) => microsToDollars(dollarsToMicros(dollars.toFixed(4)));

/** The same candles as the fake Kalshi serves, as the store would hand them over. */
function storedInputs(kind: LadderKind, book: (ticker: string, t: number) => [number, number], change?: (ticker: string, c: OutcomeCandle) => OutcomeCandle | null) {
  const markets = CASES[kind].markets("finalized");
  const stored: StoredOutcome[] = markets.map((m) => ({ ticker: m.ticker, raw: m, status: m.status!, openTime: Date.parse(m.open_time!), closeTime: Date.parse(m.close_time!) }));
  const candles = new Map(
    markets.map((m) => [
      m.ticker,
      hours(OPEN, END).flatMap((t) => {
        const [bid, ask] = book(m.ticker, t);
        const c = { endTs: t, bid: asStored(bid), ask: asStored(ask) };
        const changed = change ? change(m.ticker, c) : c;
        return changed ? [changed] : [];
      }),
    ]),
  );
  const history: StoredHistory = { candles, seeds: new Map(), covered: new Map(markets.map((m) => [m.ticker, [{ from: OPEN - HOUR_MS, to: END + 1 }]])) };
  return { stored, history };
}

describe("the release and the staleness cap", () => {
  it("is 8:30 AM New York on the close's morning, and the cap 4 PM the day before", () => {
    // EDT: a Friday close at 8:29.
    expect(releaseOf(Date.UTC(2026, 9, 2, 12, 29))).toEqual({ release: Date.UTC(2026, 9, 2, 12, 30), capStart: Date.UTC(2026, 9, 1, 20) });
    // EST: KXPAYROLLS-26JAN, whose 10:00 close the guard moves to 8:30.
    expect(releaseOf(Date.UTC(2026, 1, 11, 13, 30))).toEqual({ release: Date.UTC(2026, 1, 11, 13, 30), capStart: Date.UTC(2026, 1, 10, 21) });
    // The Monday after the switch to daylight time (Sunday, March 8, 2026): the cap is 4 PM EDT on the Sunday.
    expect(releaseOf(Date.UTC(2026, 2, 9, 12, 29))).toEqual({ release: Date.UTC(2026, 2, 9, 12, 30), capStart: Date.UTC(2026, 2, 8, 20) });
  });

  it("is unknown when the close isn't in the half hour before 8:30 on a weekday", () => {
    expect(releaseOf(Date.UTC(2026, 1, 10, 22))).toBeNull();
    expect(releaseOf(Date.UTC(2026, 9, 2, 11, 59))).toBeNull();
    expect(releaseOf(Date.UTC(2026, 9, 2, 12, 31))).toBeNull();
    expect(releaseOf(Date.UTC(2026, 9, 3, 12, 29))).toBeNull();
  });
});

describe("the reported number", () => {
  const settled = (values: number[], top: number, expiration: string | null = null): SettledStrike[] => values.map((value) => ({ value, result: value < top ? "yes" : "no", expiration }));

  it("comes from CPI's strikes when they pin it to one number", () => {
    expect(exactReported("cpi", settled([0, 10, 20, 30, 40], 30))).toEqual({ value: 30, from: "strikes" });
  });

  it("needs Kalshi's exact value past an end of the ladder, or between strikes more than a tick apart", () => {
    expect(exactReported("cpi", settled([0, 10, 20], 60))).toEqual({ value: null, problem: "no_exact_number" });
    expect(exactReported("cpi", settled([0, 10, 20], 0))).toEqual({ value: null, problem: "no_exact_number" });
    expect(exactReported("cpi", settled([0, 10, 20], 60, "0.6"))).toEqual({ value: 60, from: "expiration" });
    expect(exactReported("payrolls", settled([-25, 0, 25, 50], 57))).toEqual({ value: null, problem: "no_exact_number" });
    expect(exactReported("payrolls", settled([-25, 0, 25, 50], 57, "57,000"))).toEqual({ value: 57, from: "expiration" });
    expect(exactReported("payrolls", settled([-25, 0, 25], -92, "-92000"))).toEqual({ value: -92, from: "expiration" });
  });

  it("refuses an exact value the strikes contradict, strikes settled out of order, or a strike not settled", () => {
    expect(exactReported("payrolls", settled([-25, 0, 25, 50], 57, "12,000"))).toEqual({ value: null, problem: "reported_mismatch" });
    expect(exactReported("cpi", [{ value: 0, result: "no", expiration: null }, { value: 10, result: "yes", expiration: null }])).toEqual({ value: null, problem: "reported_mismatch" });
    expect(exactReported("cpi", [{ value: 0, result: "yes", expiration: null }, { value: 10, result: null, expiration: null }])).toEqual({ value: null, problem: "not_settled" });
  });
});

describe("an event's surprise", () => {
  for (const kind of ["cpi", "payrolls"] as const) {
    const { release, reported } = CASES[kind];
    // The 8:00 AM mark is out of order, so the last valid hour is 7:00.
    const eightAm = release - 30 * 60_000;
    const book = bookFor(kind, (t) => t === eightAm);

    it(`${kind}: is the reported number minus E at the last valid hour before 8:30`, () => {
      const { stored, history } = storedInputs(kind, book);
      const s = eventSurprise(CASES[kind].ticker, kind, stored, history);
      expect(s).toMatchObject({ close: CASES[kind].close, release, lastValid: eightAm - HOUR_MS, reported, reportedFrom: kind === "cpi" ? "strikes" : "expiration", problem: null });
      expect(s.surprise).toBeCloseTo(reported - s.expected!, 12);
    });

    it(`${kind}: is the page's own E at that hour (page equivalence)`, async () => {
      vi.stubEnv("TWELVE_DATA_API_KEY", "test-key");
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
      vi.resetModules();
      try {
        const { loadEventAnalysis } = (await import("@/lib/expected/load")) as { loadEventAnalysis: typeof LoadEventAnalysis };
        stubUpstreams({ ticker: CASES[kind].ticker, live: CASES[kind].markets("finalized"), candleTimes: hours(OPEN, END), book });
        const r = await loadEventAnalysis("TLT", CASES[kind].ticker).event;
        if (!r.ok) throw new Error(r.error.message);
        const { stored, history } = storedInputs(kind, book);
        const s = eventSurprise(CASES[kind].ticker, kind, stored, history);
        expect(r.data.phase).toBe("settled");
        expect(r.data.current!.t).toBe(s.lastValid);
        expect(r.data.current!.value).toBe(s.expected);
      } finally {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
      }
    });

    it(`${kind}: doesn't change when anything after its mark changes or is dropped (leak test)`, () => {
      const base = eventSurprise(CASES[kind].ticker, kind, ...Object.values(storedInputs(kind, book)) as [StoredOutcome[], StoredHistory]);
      const after = base.lastValid!;
      let k = 0;
      const changed = storedInputs(kind, book, (_, c) => (c.endTs <= after ? c : ++k % 3 === 0 ? null : { ...c, bid: 0.01, ask: 0.99 }));
      expect(eventSurprise(CASES[kind].ticker, kind, changed.stored, changed.history)).toEqual(base);
      // The mark's own candle does count.
      const own = storedInputs(kind, book, (_, c) => (c.endTs === after ? { ...c, bid: c.bid! - 0.005, ask: c.ask! - 0.005 } : c));
      expect(eventSurprise(CASES[kind].ticker, kind, own.stored, own.history).expected).not.toBeCloseTo(base.expected!, 9);
    });

    it(`${kind}: has none when the last valid hour is before 4 PM the day before (stale)`, () => {
      const capStart = releaseOf(CASES[kind].close)!.capStart;
      const { stored, history } = storedInputs(kind, bookFor(kind, (t) => t >= capStart - HOUR_MS));
      const s = eventSurprise(CASES[kind].ticker, kind, stored, history);
      expect(s).toMatchObject({ problem: "stale", lastValid: capStart - 2 * HOUR_MS, expected: null, surprise: null, reported });
    });
  }
});

describe("the study's events", () => {
  it("are the 42 CPI and 37 jobs events the series' rules studied", () => {
    expect(CPI_EVENTS).toHaveLength(42);
    expect(new Set(CPI_EVENTS).size).toBe(42);
    expect(PAYROLLS_EVENTS).toHaveLength(37);
    expect(new Set(PAYROLLS_EVENTS).size).toBe(37);
    for (const left of ["CPI-23FEB", "CPI-24OCT", "KXCPI-25OCT", "KXCPI-26JUL", "KXCPI-26NOV"]) expect(CPI_EVENTS).not.toContain(left);
    for (const left of ["PROLLS-23JUN", "PROLLS-23JUL", "PROLLS-23AUG", "PROLLS-23OCT", "KXPAYROLLS-25SEP", "KXPAYROLLS-26DEC"]) expect(PAYROLLS_EVENTS).not.toContain(left);
  });
});
