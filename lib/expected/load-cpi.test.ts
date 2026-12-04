// A whole CPI event through the loader: the same requests as a Fed decision's, an expected change from
// the ladder, and events the rules leave out (docs/prereg/kxcpi-rules.md).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { loadEventAnalysis as LoadEventAnalysis } from "./load";
import { cpiBook, cpiMarkets, DAY_MS, HOUR_MS, stubUpstreams, type FakeEvent } from "./test-fixtures";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/store/db", () => ({ getAppSql: () => null }));

const NOW = Date.UTC(2026, 9, 7, 16, 40, 30);
const END = Date.UTC(2026, 9, 7, 16, 40);
const OPEN = END - 40 * DAY_MS;
const CLOSE = Date.UTC(2026, 9, 14, 12, 25);
const hours = (from: number, to: number) => Array.from({ length: Math.floor((to - from) / HOUR_MS) + 1 }, (_, i) => Math.floor(from / HOUR_MS) * HOUR_MS + i * HOUR_MS);
/** 0 + 10 × (0.98 + 0.90 + 0.70 + 0.30 + 0.08 + 0.02), in hundredths of a point. */
const E = 29.8;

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
    live: cpiMarkets(ticker, { status: "active", open: OPEN, close: CLOSE }),
    candleTimes: hours(OPEN, END),
    book: cpiBook,
    ...fake,
  });
  const r = await loadEventAnalysis("TLT", ticker).event;
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
}

describe("a CPI event", () => {
  it("has the ladder's expected change now and at every hour since it opened", async () => {
    const e = await load("KXCPI-26SEP");
    expect(e).toMatchObject({ unit: "bp", label: "the expected monthly CPI change", phase: "open", decided: null, weights: [] });
    expect(e.current).toMatchObject({ missing: null, sumP: null });
    expect(e.current!.value).toBeCloseTo(E, 9);
    const valid = e.marks.filter((m) => m.value !== null);
    expect(valid.length).toBeGreaterThan(39 * 24);
    expect(valid.every((m) => Math.abs(m.value! - E) < 1e-9)).toBe(true);
    expect(e.change24h.value).toBeCloseTo(0, 9);
  });

  it("gives the chance of each reported number, adding up to 1", async () => {
    const chances = (await load("KXCPI-26SEP")).ladder!.chances!;
    expect(chances.map((c) => c.label)).toEqual(["0.0% or less", "0.1%", "0.2%", "0.3%", "0.4%", "0.5%", "Above 0.5%"]);
    expect(chances.map((c) => Number(c.p.toFixed(6)))).toEqual([0.02, 0.08, 0.2, 0.4, 0.22, 0.06, 0.02]);
  });

  it("has no expected value in an hour whose strikes are out of order, never a repaired one", async () => {
    const bad = Date.UTC(2026, 9, 7, 14);
    // From 2 PM on, the 0.3% strike's chance is 80¢, above the 0.2% strike's 70¢.
    const e = await load("KXCPI-26SEP", { book: (t, at) => (at >= bad && t.endsWith("-T0.3") ? [0.79, 0.81] : cpiBook(t)) });
    const after = e.marks.filter((m) => m.t >= bad);
    expect(after.length).toBeGreaterThan(0);
    for (const m of after) expect(m).toMatchObject({ value: null, missing: "out_of_order" });
    expect(e.marks.filter((m) => m.t < bad && m.t > OPEN + DAY_MS).every((m) => m.missing === null)).toBe(true);
  });

  it("says what a settled event reported", async () => {
    const close = Date.UTC(2026, 9, 6, 12, 25);
    const e = await load("KXCPI-26SEP", { live: cpiMarkets("KXCPI-26SEP", { status: "finalized", open: OPEN, close, reported: 0.3 }) });
    expect(e).toMatchObject({ phase: "settled", decided: { label: "0.3%" } });
    expect(e.current!.value).toBeCloseTo(E, 9);
  });

  it("is left out without a study when it's a shutdown month, has too few strikes, or too little coverage", async () => {
    const shutdown = await load("KXCPI-25OCT");
    expect(shutdown.ladder!.excluded).toContain("shutdown");
    const short = await load("KXCPI-26SEP", { live: cpiMarkets("KXCPI-26SEP", { status: "active", open: OPEN, close: CLOSE }).slice(0, 4) });
    expect(short.ladder!.excluded).toContain("only 4 strikes");
    // Out of order until the last day: under half its trading hours have a value.
    const thin = await load("KXCPI-26SEP", { book: (t, at) => (at < END - DAY_MS && t.endsWith("-T0.3") ? [0.79, 0.81] : cpiBook(t)) });
    expect(thin.ladder!.excluded).toMatch(/^Only \d+% of its trading hours/);
    for (const e of [shutdown, short, thin]) {
      expect(e).toMatchObject({ current: null, marks: [], chart: [] });
      expect(e.outcomes.length).toBeGreaterThan(0);
    }
  });
});
