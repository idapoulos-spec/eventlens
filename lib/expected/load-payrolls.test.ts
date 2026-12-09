// A whole jobs event through the loader: the same requests as a CPI event's, an expected number from
// the ladder with its ends one gap further out, no value in hours without any quote, and events the
// rules leave out (docs/prereg/kxpayrolls-rules.md).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { loadEventAnalysis as LoadEventAnalysis } from "./load";
import { DAY_MS, HOUR_MS, payrollsBook, payrollsMarkets, stubUpstreams, type FakeEvent } from "./test-fixtures";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/store/db", () => ({ getAppSql: () => null }));

const NOW = Date.UTC(2026, 9, 7, 16, 40, 30);
const END = Date.UTC(2026, 9, 7, 16, 40);
const OPEN = END - 40 * DAY_MS;
const CLOSE = Date.UTC(2026, 10, 6, 13, 29);
const hours = (from: number, to: number) => Array.from({ length: Math.floor((to - from) / HOUR_MS) + 1 }, (_, i) => Math.floor(from / HOUR_MS) * HOUR_MS + i * HOUR_MS);
/**
 * The strikes −25, 0, 25, …, 100, 150 thousand: a number at or below −25 counts as −37 (half a 25k
 * step below), each gap at its middle, and one above 150 as 175.5 (half the 50k gap above). So E is
 * 0.05·−37 + 0.07·−12 + 0.18·13 + 0.2·38 + 0.2·63 + 0.18·88 + 0.07·125.5 + 0.05·175.5.
 */
const E = 53.25;

let loadEventAnalysis: typeof LoadEventAnalysis;
beforeEach(async () => {
  vi.stubEnv("TWELVE_DATA_API_KEY", "test-key");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.resetModules();
  ({ loadEventAnalysis } = await import("./load"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function load(ticker: string, fake: Partial<FakeEvent> = {}) {
  stubUpstreams({
    ticker,
    live: payrollsMarkets(ticker, { status: "active", open: OPEN, close: CLOSE }),
    candleTimes: hours(OPEN, END),
    book: payrollsBook,
    ...fake,
  });
  const r = await loadEventAnalysis("TLT", ticker).event;
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
}

/** No usable quote (a bid of 0 and an ask of $1) before `until`, the strike's own book after it. */
const silentUntil = (until: number) => (ticker: string, t: number): [number, number] => (t < until ? [0, 1] : payrollsBook(ticker));

describe("a jobs event", () => {
  it("has the ladder's expected number now and at every hour since it opened, in thousands of jobs", async () => {
    const e = await load("KXPAYROLLS-26SEP");
    expect(e).toMatchObject({ unit: "thousand jobs", label: "the expected monthly jobs number", phase: "open", decided: null, weights: [], ladder: { kind: "payrolls", excluded: null } });
    expect(e.current).toMatchObject({ missing: null, sumP: null });
    expect(e.current!.value).toBeCloseTo(E, 9);
    const valid = e.marks.filter((m) => m.value !== null);
    expect(valid.length).toBeGreaterThan(39 * 24);
    expect(valid.every((m) => Math.abs(m.value! - E) < 1e-9)).toBe(true);
  });

  it("gives the chance of each range of numbers, adding up to 1", async () => {
    const chances = (await load("KXPAYROLLS-26SEP")).ladder!.chances!;
    expect(chances.map((c) => c.label)).toEqual(["−25k or less", "−24k to 0", "1k to 25k", "26k to 50k", "51k to 75k", "76k to 100k", "101k to 150k", "Above 150k"]);
    expect(chances.map((c) => Number(c.p.toFixed(6)))).toEqual([0.05, 0.07, 0.18, 0.2, 0.2, 0.18, 0.07, 0.05]);
  });

  it("has no expected value in an hour when no strike has a quote, and keeps the hours after", async () => {
    const quoted = END - 30 * DAY_MS;
    const e = await load("KXPAYROLLS-26SEP", { book: silentUntil(quoted) });
    expect(e.ladder!.excluded).toBeNull();
    const before = e.marks.filter((m) => m.t > OPEN && m.t < quoted);
    expect(before.length).toBeGreaterThan(0);
    for (const m of before) expect(m).toMatchObject({ value: null, missing: "no_quote" });
    expect(e.marks.filter((m) => m.t >= quoted).every((m) => m.value !== null && Math.abs(m.value - E) < 1e-9)).toBe(true);
  });

  it("is left out when hours without any quote leave less than half its trading hours with a value", async () => {
    const e = await load("KXPAYROLLS-26SEP", { book: silentUntil(END - 10 * DAY_MS) });
    expect(e.ladder!.excluded).toMatch(/^Only \d+% of its trading hours have an expected value\. At least 50% is needed/);
    expect(e).toMatchObject({ current: null, marks: [], chart: [] });
  });

  it("says what a settled event reported: Kalshi's number, or the range its strikes settled in", async () => {
    const close = Date.UTC(2026, 9, 2, 12, 29);
    const settled = await load("KXPAYROLLS-26SEP", { live: payrollsMarkets("KXPAYROLLS-26SEP", { status: "finalized", open: OPEN, close, reported: 57 }) });
    expect(settled).toMatchObject({ phase: "settled", decided: { label: "57,000" } });
    expect(settled.current!.value).toBeCloseTo(E, 9);
    const negative = await load("KXPAYROLLS-26SEP", { live: payrollsMarkets("KXPAYROLLS-26SEP", { status: "finalized", open: OPEN, close, reported: -92 }) });
    expect(negative.decided!.label).toBe("−92,000");
    const range = await load("KXPAYROLLS-26SEP", { live: payrollsMarkets("KXPAYROLLS-26SEP", { status: "finalized", open: OPEN, close, reported: 57, expiration: false }) });
    expect(range.decided!.label).toBe("51,000 to 75,000");
  });

  it("ends at 8:30 AM on release day when Kalshi closes later, as for KXPAYROLLS-26JAN", async () => {
    const release = Date.UTC(2026, 1, 11, 13, 30);
    const open = release - 40 * DAY_MS;
    const e = await load("KXPAYROLLS-26JAN", {
      live: payrollsMarkets("KXPAYROLLS-26JAN", { status: "finalized", open, close: Date.UTC(2026, 1, 11, 15), reported: 130 }),
      candleTimes: hours(open, release + 2 * HOUR_MS),
    });
    expect(e.firstClose).toBe(release);
    expect(e.marks.filter((m) => m.t >= release).every((m) => m.value === null)).toBe(true);
    expect(e.current!.t).toBeLessThan(release);
  });

  it("is left out without a study when it's a shutdown month or has too few strikes", async () => {
    const shutdown = await load("KXPAYROLLS-25OCT");
    expect(shutdown.ladder!.excluded).toContain("shutdown");
    expect(shutdown.ladder!.excluded).toContain("Dec 16");
    const short = await load("KXPAYROLLS-26SEP", { live: payrollsMarkets("KXPAYROLLS-26SEP", { status: "active", open: OPEN, close: CLOSE }).slice(0, 4) });
    expect(short.ladder!.excluded).toContain("only 4 strikes");
    for (const e of [shutdown, short]) {
      expect(e).toMatchObject({ current: null, marks: [], chart: [] });
      expect(e.outcomes.length).toBeGreaterThan(0);
    }
  });

  it("reads a legacy event's ticker", async () => {
    const e = await load("PROLLS-23DECB", { live: payrollsMarkets("PROLLS-23DECB", { status: "active", open: OPEN, close: CLOSE }) });
    expect(e.ladder).toMatchObject({ kind: "payrolls", excluded: null });
    expect(e.current!.value).toBeCloseTo(E, 9);
  });
});
