import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mulberry32 } from "@/lib/analytics/random";
import {
  mayLean,
  outcomeAt,
  panelInputAt,
  replayPeriod,
  signalAt,
  TRACK_RECORD,
  type MomentInput,
  type ReplayPeriod,
} from "@/lib/analytics/track-record";
import { computeChanges } from "@/lib/analytics/changes";
import type { StoredHistory, StoredOutcome } from "@/lib/expected/store";
import { seedCandles, seedCoverage, seedMarket, seedRun } from "@/lib/history/test-fixtures";
import { DAY_MS, HOUR_MS, linkSymbol, stubWorld, worldEvent, type WorldMarket } from "@/lib/history/test-world";
import type { StockBar } from "@/lib/market-data/types";
import { createTestDb, type TestDb } from "@/lib/store/test-db";
import type { loadEventAnalysis as LoadEventAnalysis } from "@/lib/expected/load";
import type { readStoredHistory as ReadStoredHistory, readStoredOutcomes as ReadStoredOutcomes } from "@/lib/expected/store";
import type { getTimeSeries as GetTimeSeries } from "@/lib/market-data/twelve-data";
import type { MeetingPeriod } from "./periods";
import { benchmarkSide, eventPeriod, stockSide, type Bars, type EventData } from "./replay";

// The replay's inputs come from the store's reads and Twelve Data's bars, as the run script gets
// them, in the fake world: the same world the page's pins and accuracy tests use.

vi.setConfig({ testTimeout: 120_000 });
vi.mock("server-only", () => ({}));
const appSql = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/db", () => ({ getAppSql: appSql }));

// As in page-pins.test.tsx: Wednesday, Oct 7, 2026, 12:40 PM New York.
const NOW = Date.UTC(2026, 9, 7, 16, 40, 30);
const SETTLED = { status: "finalized" as const, open: Date.UTC(2025, 2, 3, 14), close: Date.UTC(2025, 11, 10, 19), archived: true };
const EVENT = worldEvent("KXFEDDECISION-25DEC", SETTLED, { bounded: true });
/**
 * The event's expected value (bp, from the outcomes' mids, ">25" as 50) as a quote path whose mid in
 * cents is 50 + 4E, for linkSymbol: no single outcome tracks E (the hold outcome trades against a
 * random other one).
 */
function expectedPath(markets: WorldMarket[]): WorldMarket {
  const value: Record<string, number> = { C26: -50, C25: -25, H0: 0, H25: 25, H26: 50 };
  const times = [...new Set(markets.flatMap((m) => m.quotes.map((q) => q.t)))].sort((a, b) => a - b);
  const mids = new Map<string, number>();
  const quotes = times.map((t) => {
    for (const m of markets) {
      const q = m.quotes.findLast((x) => x.t <= t);
      if (q) mids.set(m.ticker.split("-").at(-1)!, (q.bid + q.ask) / 2);
    }
    let num = 0;
    let den = 0;
    for (const [suffix, mid] of mids) {
      num += value[suffix] * mid;
      den += mid;
    }
    const cents = 50 + (4 * num) / den;
    return { t, bid: cents - 1, ask: cents + 1 };
  });
  return { ...markets[0], quotes };
}
// A stock that moves with E in the same hour and an hour later, so the signal can lean (as in accuracy.test.tsx).
const LINKED = "TRKLA";
linkSymbol(LINKED, expectedPath(EVENT), 0.004, 0, [{ perCent: 0.006, lagHours: 1 }]);
// A front-meeting period: from 40 days before the decision to the decision.
const PERIOD: MeetingPeriod = { event: "KXFEDDECISION-25DEC", from: SETTLED.close - 40 * DAY_MS, to: SETTLED.close, previous: "KXFEDDECISION-25OCT" };
const HISTORY_FROM = PERIOD.from - 200 * DAY_MS;

let db: TestDb;
let loadEventAnalysis: typeof LoadEventAnalysis;
let readStoredOutcomes: typeof ReadStoredOutcomes;
let readStoredHistory: typeof ReadStoredHistory;
let getTimeSeries: typeof GetTimeSeries;

beforeEach(async () => {
  vi.stubEnv("TWELVE_DATA_API_KEY", "test-key");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.resetModules();
  ({ loadEventAnalysis } = await import("@/lib/expected/load"));
  ({ readStoredOutcomes, readStoredHistory } = await import("@/lib/expected/store"));
  ({ getTimeSeries } = await import("@/lib/market-data/twelve-data"));
  db = await createTestDb();
  appSql.mockReturnValue(null);
  stubWorld(EVENT);
  const run = await seedRun(db.sql);
  for (const m of EVENT) {
    const id = await seedMarket(db.sql, { ticker: m.ticker, status: m.status, openTime: m.open, closeTime: m.close, raw: m.raw });
    await seedCandles(db.sql, run, id, m.quotes.map((q) => ({ t: q.t, bid: q.bid / 100, ask: q.ask / 100 })));
    await seedCoverage(db.sql, run, "kalshi", m.ticker, "60", m.open, m.close + HOUR_MS);
  }
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  appSql.mockReset();
  await db.close();
});

const asApp = <T,>(fn: () => Promise<T>) =>
  db.asRole("eventlens_app", (sql) => {
    appSql.mockReturnValue(sql);
    return fn();
  });

/** The event as the run script reads it: its stored outcomes and their history around the period. */
const readEvent = (): Promise<EventData> =>
  db.asRole("eventlens_app", async (sql) => ({
    ticker: PERIOD.event,
    outcomes: await readStoredOutcomes(sql, PERIOD.event),
    history: await readStoredHistory(sql, PERIOD.event, { from: HISTORY_FROM, to: PERIOD.to }),
  }));

/** A symbol's bars as the run script fetches them: one 30-minute and one daily request. */
async function fetchBars(symbol: string): Promise<Bars> {
  const dates = { startDate: new Date(HISTORY_FROM).toISOString().slice(0, 10), endDate: new Date(PERIOD.to + 15 * DAY_MS).toISOString().slice(0, 10) };
  const [half, daily] = await Promise.all([getTimeSeries(symbol, "30min", 5000, "test-key", dates), getTimeSeries(symbol, "1day", 5000, "test-key", { startDate: dates.startDate })]);
  return { halfHourly: half.bars, daily: daily.bars };
}

/** Decision times in the period right after a Kalshi move (a lean is possible), spread across it. */
function candidateTimes(period: ReplayPeriod, count: number): number[] {
  const rows = period.segments[0].rows;
  const { changes } = computeChanges([...rows], TRACK_RECORD.scale);
  const times = rows
    .filter((r) => r.t + TRACK_RECORD.asOfDelayMs >= period.from && r.t + TRACK_RECORD.asOfDelayMs < period.to)
    .filter((r) => mayLean(changes, r, "hourly", TRACK_RECORD.threshold))
    .map((r) => r.t + TRACK_RECORD.asOfDelayMs);
  return Array.from({ length: count }, (_, i) => times[Math.floor(((i + 0.5) * times.length) / count)]);
}

describe("the replay's inputs are the page's", () => {
  it("at a decision time: the same rows, window, and benchmark closes as the page's frozen as-of analysis", async () => {
    const event = await readEvent();
    const stock = stockSide(await fetchBars(LINKED));
    const spy = benchmarkSide("SPY", await fetchBars("SPY"));
    const period = eventPeriod(PERIOD, event, stock.hourly);
    const asOf = candidateTimes(period, 1)[0];
    const ours = panelInputAt({ rows: period.segments[0].rows, closes: spy.hourly, asOf });

    const page = await asApp(async () => {
      const { event: e, stockData, benchmarkData } = loadEventAnalysis(LINKED, PERIOD.event, { asOf });
      const [ev, s, b] = await Promise.all([e, stockData, benchmarkData]);
      if (!ev.ok || !s.ok || !b?.ok) throw new Error("the page didn't load");
      const { eventResearchRows, lastRows } = await import("@/lib/history/rows");
      const rows = lastRows(eventResearchRows({ marks: ev.data.marks, research: s.data.research, fetchedAt: s.data.historyFetchedAt }));
      return { rows, closes: b.data.hourly };
    });
    expect(page.rows.asOf).toBe(asOf);
    expect(ours.from).toBe(page.rows.asOf - TRACK_RECORD.windowDays * DAY_MS);
    expect(ours.full.length).toBeGreaterThan(300);
    expect(ours.full).toEqual(page.rows.hourly);
    const pageCloses = new Map(page.closes.map((p) => [p.t, p.value]));
    const ourCloses = new Map(ours.closes!.map((p) => [p.t, p.value]));
    for (const r of ours.full) expect(ourCloses.get(r.t)).toBe(pageCloses.get(r.t));
  });
});

/** Perturbs everything after `t`: candles, a market listed later, the stock's and the benchmark's bars. */
function afterT(t: number, event: EventData, bars: Record<string, Bars>, seed: number): { event: EventData; bars: Record<string, Bars> } {
  const rng = mulberry32(seed);
  const candles = new Map(
    [...event.history.candles].map(([ticker, list]) => [
      ticker,
      list.flatMap((c) => (c.endTs <= t ? [c] : rng() < 0.2 ? [] : [{ ...c, bid: Math.round(rng() * 40) / 100 + 0.01, ask: Math.round(rng() * 40) / 100 + 0.45 }])),
    ]),
  );
  // An outcome listed a day after t that duplicates an existing value: mapped with the others, it would break the event.
  const later = event.outcomes.find((o) => o.ticker.endsWith("-H25"))!;
  const extra: StoredOutcome = { ...later, ticker: `${PERIOD.event}-H25B`, openTime: t + DAY_MS, raw: { ...later.raw, ticker: `${PERIOD.event}-H25B`, open_time: new Date(t + DAY_MS).toISOString() } };
  candles.set(extra.ticker, [{ endTs: t + DAY_MS + HOUR_MS, bid: 0.2, ask: 0.22 }]);
  const history: StoredHistory = { ...event.history, candles, covered: new Map([...event.history.covered, [extra.ticker, [{ from: t + DAY_MS, to: PERIOD.to }]]]) };
  const shuffle = (list: StockBar[]) => list.map((b) => (b.t <= t ? b : { ...b, close: b.close * Math.exp((rng() - 0.5) * 0.1) }));
  const out: Record<string, Bars> = {};
  for (const [symbol, b] of Object.entries(bars)) out[symbol] = { halfHourly: shuffle(b.halfHourly), daily: shuffle(b.daily) };
  return { event: { ...event, outcomes: [...event.outcomes, extra], history }, bars: out };
}

describe("the leak test: nothing after a decision time changes the decision", () => {
  it("with every candle, listing, and bar after t changed, the signal at t is the same in every number", async () => {
    const event = await readEvent();
    const bars = { [LINKED]: await fetchBars(LINKED), SPY: await fetchBars("SPY") };
    const build = (e: EventData, b: Record<string, Bars>) => {
      const stock = stockSide(b[LINKED]);
      const spy = benchmarkSide("SPY", b.SPY);
      return { period: eventPeriod(PERIOD, e, stock.hourly), stock, spy };
    };
    const original = build(event, bars);
    const times = candidateTimes(original.period, 4);
    const rules = new Set<string>();
    for (const [i, asOf] of times.entries()) {
      const changed = afterT(asOf, event, bars, 9_099_600 + i);
      const perturbed = build(changed.event, changed.bars);
      // The listing after t starts a later segment; t reads the first.
      expect(perturbed.period.segments.length).toBe(2);
      const at = (p: typeof original): MomentInput => ({ rows: p.period.segments[0].rows, closes: p.spy.hourly, asOf });
      expect(panelInputAt(at(perturbed))).toEqual(panelInputAt(at(original)));
      const before = signalAt(at(original));
      expect(signalAt(at(perturbed))).toEqual(before);
      rules.add(before.decision.rule);
      // The change did reach the future: the outcome after t differs.
      const o1 = outcomeAt(original.stock.series, original.spy.series, asOf, 1, 1)!;
      const o2 = outcomeAt(perturbed.stock.series, perturbed.spy.series, asOf, 1, 1)!;
      expect(o2.entry).toBe(o1.entry);
      expect(o2.value).not.toBe(o1.value);
    }
    // The moments reach past the lead-lag rules into the lead's leave-one-out check (S6 here).
    expect([...rules].some((r) => !["no_lead", "both_ways", "no_adjusted", "no_p"].includes(r))).toBe(true);
  });

  it("the replay's moments before t, onsets included, don't change either", async () => {
    const event = await readEvent();
    const bars = { [LINKED]: await fetchBars(LINKED), SPY: await fetchBars("SPY") };
    const stock = stockSide(bars[LINKED]);
    const spy = benchmarkSide("SPY", bars.SPY);
    const period = eventPeriod(PERIOD, event, stock.hourly);
    const t = candidateTimes(period, 2)[0];
    const short = { ...period, to: t + 1 };
    const changed = afterT(t, event, bars, 9_099_610);
    const stock2 = stockSide(changed.bars[LINKED]);
    const spy2 = benchmarkSide("SPY", changed.bars.SPY);
    const period2 = { ...eventPeriod(PERIOD, changed.event, stock2.hourly), to: t + 1 };
    // The three days up to and including t.
    const a = replayPeriod({ ...short, from: t - 3 * DAY_MS }, spy.hourly);
    const b = replayPeriod({ ...period2, from: t - 3 * DAY_MS }, spy2.hourly);
    expect(b).toEqual(a);
    expect(a.length).toBeGreaterThan(10);
  });
});
