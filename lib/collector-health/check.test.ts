import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { targetRange } from "@/lib/collect/kalshi/ranges";
import { seedCoverage } from "@/lib/history/test-fixtures";
import type { KalshiPeriod, RunStatus, WatchKind } from "@/lib/store/schema";
import type { Sql } from "@/lib/store/sql";
import { createTestDb, type TestDb } from "@/lib/store/test-db";
import { saveWatchItem, setWatchActive } from "@/lib/store/watchlist";
import { assess, isDue, readCollectorHealth, readKalshiRuns } from "./check";
import { HOUR_MS, STALE_AFTER_MS } from "./window";

const MINUTE = 60_000;
const DAY = 24 * HOUR_MS;
// Thursday, Dec 10, 2026, 9:47 AM New York.
const NOW = Date.UTC(2026, 11, 10, 14, 47);
const W = STALE_AFTER_MS;
const START = NOW - W;

let db: TestDb;

beforeEach(async () => {
  db = await createTestDb();
  // The migration's watchlist has KXFEDDECISION active, added when the test store was made: start each test without it.
  await db.sql.query("delete from watchlist where kind <> 'stock'");
});
afterEach(() => db.close());

async function run(sql: Sql, status: RunStatus, finishedAt: number | null, { startedAt = (finishedAt ?? NOW) - 2 * MINUTE, error = null as string | null } = {}) {
  const [row] = await sql.query<{ id: number }>(
    `insert into collection_runs (collector, mode, trigger, started_at, finished_at, status, error)
     values ('kalshi', 'incremental', 'schedule', $1, $2, $3, $4) returning id`,
    [new Date(startedAt), finishedAt === null ? null : new Date(finishedAt), status, error],
  );
  return row.id;
}

async function watch(sql: Sql, kind: WatchKind, key: string, addedAt: number, intervals: string[] = ["60", "1440"]) {
  await saveWatchItem(sql, { kind, key, intervals });
  await sql.query("update watchlist set added_at = $3 where kind = $1 and key = $2", [kind, key, new Date(addedAt)]);
}

interface MarketSeed {
  ticker: string;
  open: number | null;
  close: number | null;
  settlement?: number | null;
  series?: string;
  event?: string;
}

async function market(sql: Sql, { ticker, open, close, settlement = null, series, event }: MarketSeed) {
  const eventTicker = event ?? ticker.split("-").slice(0, 2).join("-");
  await sql.query(
    `insert into kalshi_markets (ticker, event_ticker, series_ticker, status, open_time, close_time, settlement_ts, source, raw)
     values ($1, $2, $3, 'active', $4, $5, $6, 'live', '{}')`,
    [ticker, eventTicker, series ?? ticker.split("-")[0], ...[open, close, settlement].map((t) => (t === null ? null : new Date(t)))],
  );
}

/** Coverage of a market's periods from `from` to `to`, recorded by `runId`. */
async function cover(sql: Sql, runId: number, ticker: string, from: number, to: number, periods: KalshiPeriod[] = ["60", "1440"]) {
  for (const p of periods) await seedCoverage(sql, runId, "kalshi", ticker, p, from, to);
}

const health = (windowMs = W) => db.asRole("eventlens_app", (sql) => readCollectorHealth(sql, { now: NOW, windowMs }));
const check = async (windowMs = W) => assess(await health(windowMs));

const OPEN = { open: NOW - 200 * DAY, close: NOW + 9 * DAY };

describe("the collector's runs", () => {
  it("is fresh after a recent successful run, with every open market covered past the window's start", async () => {
    const id = await run(db.sql, "ok", NOW - 3 * HOUR_MS);
    await watch(db.sql, "kalshi_series", "KXFEDDECISION", NOW - 100 * DAY);
    await market(db.sql, { ticker: "KXFEDDECISION-26DEC-H0", ...OPEN });
    await market(db.sql, { ticker: "KXFEDDECISION-26DEC-C25", ...OPEN });
    // Settled a year ago and never covered: not the freshness check's business.
    await market(db.sql, { ticker: "KXFEDDECISION-25DEC-H0", open: NOW - 600 * DAY, close: NOW - 365 * DAY });
    for (const t of ["KXFEDDECISION-26DEC-H0", "KXFEDDECISION-26DEC-C25"]) await cover(db.sql, id, t, OPEN.open, NOW - 3 * HOUR_MS - 5 * MINUTE);

    const result = await check();
    expect(result).toMatchObject({ status: "fresh", runCurrent: true, checkedAt: NOW, windowMs: W });
    expect(result.runs.lastOk).toMatchObject({ id, status: "ok", finishedAt: NOW - 3 * HOUR_MS, error: null });
    expect(result.runs.latest?.id).toBe(id);
    expect(result.items).toEqual([
      { kind: "kalshi_series", key: "KXFEDDECISION", addedAt: NOW - 100 * DAY, markets: 3, due: 2, behind: [], state: "current" },
    ]);
  });

  it("is stale when no run has ever succeeded", async () => {
    await run(db.sql, "partial", NOW - HOUR_MS, { error: "2 windows failed; 1 series with gaps" });
    const result = await check();
    expect(result).toMatchObject({ status: "stale", runCurrent: false, items: [] });
    expect(result.runs.lastOk).toBeNull();
    expect(result.runs.latest).toMatchObject({ status: "partial", error: "2 windows failed; 1 series with gaps" });
  });

  it("is stale when the last successful run finished before the window, though later runs ran", async () => {
    const ok = await run(db.sql, "ok", NOW - 40 * HOUR_MS);
    const partial = await run(db.sql, "partial", NOW - 30 * HOUR_MS);
    const failed = await run(db.sql, "failed", NOW - 6 * HOUR_MS, { error: "Market discovery failed: timeout" });
    await watch(db.sql, "kalshi_series", "KXCPI", NOW - 100 * DAY);
    await market(db.sql, { ticker: "KXCPI-26DEC-T0.3", ...OPEN });
    // The partial run still covered the market, so the series is current: the runs alone make it stale.
    await cover(db.sql, partial, "KXCPI-26DEC-T0.3", OPEN.open, NOW - 30 * HOUR_MS);

    const result = await check();
    expect(result).toMatchObject({ status: "stale", runCurrent: false });
    expect(result.runs.lastOk?.id).toBe(ok);
    expect(result.runs.latest).toMatchObject({ id: failed, status: "failed", error: "Market discovery failed: timeout" });
    expect(result.items.map((i) => i.state)).toEqual(["current"]);
  });

  it("counts a run that finished exactly at the window's start, and a running run doesn't count", async () => {
    await run(db.sql, "ok", START);
    await run(db.sql, "running", null, { startedAt: NOW - 10 * MINUTE });
    const result = await check();
    expect(result).toMatchObject({ status: "fresh", runCurrent: true });
    expect(result.runs.latest).toMatchObject({ status: "running", finishedAt: null });

    // A minute shorter window starts after it finished.
    expect(await check(W - MINUTE)).toMatchObject({ status: "stale", runCurrent: false });
  });

  it("finds the last successful run by when it finished, not by id", async () => {
    // A long backfill started first and finished after a quick incremental run.
    const backfill = await run(db.sql, "ok", NOW - HOUR_MS, { startedAt: NOW - 3 * HOUR_MS });
    await run(db.sql, "ok", NOW - 2 * HOUR_MS);
    expect((await db.asRole("eventlens_app", readKalshiRuns)).lastOk?.id).toBe(backfill);
  });
});

describe("watched items", () => {
  let runId: number;
  beforeEach(async () => {
    runId = await run(db.sql, "ok", NOW - 2 * HOUR_MS);
  });

  it("is stale when one open market of a series stopped advancing, in either period", async () => {
    await watch(db.sql, "kalshi_series", "KXFEDDECISION", NOW - 100 * DAY);
    for (const t of ["KXFEDDECISION-26DEC-H0", "KXFEDDECISION-26DEC-C25", "KXFEDDECISION-27JAN-H0"]) await market(db.sql, { ticker: t, ...OPEN });
    await cover(db.sql, runId, "KXFEDDECISION-26DEC-H0", OPEN.open, NOW - 2 * HOUR_MS);
    await cover(db.sql, runId, "KXFEDDECISION-26DEC-C25", OPEN.open, NOW - 40 * HOUR_MS);
    // Hourly candles current, daily ones not.
    await cover(db.sql, runId, "KXFEDDECISION-27JAN-H0", OPEN.open, NOW - 2 * HOUR_MS, ["60"]);
    await cover(db.sql, runId, "KXFEDDECISION-27JAN-H0", OPEN.open, START - MINUTE, ["1440"]);

    const result = await check();
    expect(result.status).toBe("stale");
    expect(result.runCurrent).toBe(true);
    expect(result.items).toEqual([
      expect.objectContaining({ key: "KXFEDDECISION", markets: 3, due: 3, behind: ["KXFEDDECISION-26DEC-C25", "KXFEDDECISION-27JAN-H0"], state: "behind" }),
    ]);
  });

  it("counts a market never covered at all as behind", async () => {
    await watch(db.sql, "kalshi_series", "KXPAYROLLS", NOW - 100 * DAY);
    await market(db.sql, { ticker: "KXPAYROLLS-26DEC-T50", ...OPEN });
    expect((await check()).items[0]).toMatchObject({ due: 1, behind: ["KXPAYROLLS-26DEC-T50"], state: "behind" });
  });

  it("keeps a market that closed within the window due until it's covered past the window's start", async () => {
    await watch(db.sql, "kalshi_series", "KXCPI", NOW - 100 * DAY);
    const closed = { open: NOW - 60 * DAY, close: NOW - 10 * HOUR_MS };
    await market(db.sql, { ticker: "KXCPI-26NOV-T0.2", ...closed });
    await market(db.sql, { ticker: "KXCPI-26NOV-T0.3", ...closed, settlement: NOW - 9 * HOUR_MS });
    // Covered through its end: one period after the later of close and settlement.
    await cover(db.sql, runId, "KXCPI-26NOV-T0.2", closed.open, closed.close + 60 * MINUTE, ["60"]);
    await cover(db.sql, runId, "KXCPI-26NOV-T0.2", closed.open, closed.close + DAY, ["1440"]);
    // Last fetched before the window.
    await cover(db.sql, runId, "KXCPI-26NOV-T0.3", closed.open, NOW - 40 * HOUR_MS);

    expect((await check()).items[0]).toMatchObject({ markets: 2, due: 2, behind: ["KXCPI-26NOV-T0.3"], state: "behind" });
  });

  it("leaves out markets that ended before the window, gaps and all, so a series with nothing open passes", async () => {
    await watch(db.sql, "kalshi_series", "KXCPI", NOW - 400 * DAY);
    await market(db.sql, { ticker: "KXCPI-26OCT-T0.3", open: NOW - 90 * DAY, close: NOW - 40 * DAY });
    await cover(db.sql, runId, "KXCPI-26OCT-T0.3", NOW - 90 * DAY, NOW - 80 * DAY);
    await market(db.sql, { ticker: "KXCPI-26SEP-T0.3", open: NOW - 120 * DAY, close: NOW - 70 * DAY });

    const result = await check();
    expect(result.status).toBe("fresh");
    expect(result.items[0]).toMatchObject({ markets: 2, due: 0, behind: [], state: "nothing open" });
  });

  it("doesn't expect history yet from a market that opened within the window, or one without an open time", async () => {
    await watch(db.sql, "kalshi_series", "KXPAYROLLS", NOW - 100 * DAY);
    await market(db.sql, { ticker: "KXPAYROLLS-27JAN-T50", open: NOW - 10 * HOUR_MS, close: NOW + 30 * DAY });
    await market(db.sql, { ticker: "KXPAYROLLS-27FEB-T50", open: null, close: NOW + 60 * DAY });
    expect(await check()).toMatchObject({ status: "fresh", items: [expect.objectContaining({ markets: 2, due: 0, state: "nothing open" })] });
  });

  it("calls an item with no stored markets stale once it was added before the window, and new within it", async () => {
    await watch(db.sql, "kalshi_series", "KXOLDSERIES", START - MINUTE);
    await watch(db.sql, "kalshi_series", "KXNEWSERIES", NOW - 2 * HOUR_MS);
    const result = await check();
    expect(result.status).toBe("stale");
    expect(result.items).toEqual([
      expect.objectContaining({ key: "KXNEWSERIES", markets: 0, state: "new" }),
      expect.objectContaining({ key: "KXOLDSERIES", markets: 0, state: "no markets" }),
    ]);

    await db.sql.query("delete from watchlist where key = 'KXOLDSERIES'");
    expect((await check()).status).toBe("fresh");
  });

  it("matches an event by its event ticker and a market by its ticker, checking only the periods each asks for", async () => {
    await watch(db.sql, "kalshi_event", "KXCPI-26DEC", NOW - 100 * DAY, ["60"]);
    await watch(db.sql, "kalshi_market", "KXPAYROLLS-26DEC-T50", NOW - 100 * DAY);
    await market(db.sql, { ticker: "KXCPI-26DEC-T0.3", ...OPEN, series: "KXCPI", event: "KXCPI-26DEC" });
    await market(db.sql, { ticker: "KXCPI-27JAN-T0.3", ...OPEN, series: "KXCPI", event: "KXCPI-27JAN" });
    await market(db.sql, { ticker: "KXPAYROLLS-26DEC-T50", ...OPEN });
    await market(db.sql, { ticker: "KXPAYROLLS-26DEC-T75", ...OPEN });
    // The event asks for hourly candles only, so its missing daily coverage doesn't count.
    await cover(db.sql, runId, "KXCPI-26DEC-T0.3", OPEN.open, NOW - 2 * HOUR_MS, ["60"]);
    await cover(db.sql, runId, "KXPAYROLLS-26DEC-T50", OPEN.open, NOW - 50 * HOUR_MS);

    const result = await check();
    expect(result.status).toBe("stale");
    expect(result.items).toEqual([
      { kind: "kalshi_event", key: "KXCPI-26DEC", addedAt: NOW - 100 * DAY, markets: 1, due: 1, behind: [], state: "current" },
      { kind: "kalshi_market", key: "KXPAYROLLS-26DEC-T50", addedAt: NOW - 100 * DAY, markets: 1, due: 1, behind: ["KXPAYROLLS-26DEC-T50"], state: "behind" },
    ]);
  });

  it("ignores stock items and inactive Kalshi items", async () => {
    await db.sql.query("update watchlist set active = true where kind = 'stock' and key = 'SPY'");
    await watch(db.sql, "kalshi_series", "KXPAYROLLS", NOW - 100 * DAY);
    await market(db.sql, { ticker: "KXPAYROLLS-26DEC-T50", ...OPEN });
    await setWatchActive(db.sql, "kalshi_series", "KXPAYROLLS", false);

    expect(await check()).toMatchObject({ status: "fresh", runCurrent: true, items: [] });
  });
});

describe("isDue", () => {
  const P = "60" as const;

  it("follows the collector's targetRange at both ends of the window", () => {
    // Opened exactly at the window's start: nothing before it to expect.
    expect(isDue({ openTime: START, closeTime: NOW + DAY, settlementTs: null }, P, NOW, W)).toBe(false);
    expect(isDue({ openTime: START - MINUTE, closeTime: NOW + DAY, settlementTs: null }, P, NOW, W)).toBe(true);

    // Its last candle ends one period after the close: due only while that's after the window's start.
    const endsAtStart = { openTime: NOW - 90 * DAY, closeTime: START - 60 * MINUTE, settlementTs: null };
    expect(targetRange(endsAtStart, P, NOW)?.to).toBe(START);
    expect(isDue(endsAtStart, P, NOW, W)).toBe(false);
    expect(isDue({ ...endsAtStart, closeTime: endsAtStart.closeTime + MINUTE }, P, NOW, W)).toBe(true);
    // A later settlement keeps it due, as it keeps the collector fetching.
    expect(isDue({ ...endsAtStart, settlementTs: NOW - HOUR_MS }, P, NOW, W)).toBe(true);
  });

  it("never expects a market without an open time", () => {
    expect(isDue({ openTime: null, closeTime: NOW + DAY, settlementTs: null }, P, NOW, W)).toBe(false);
  });
});

describe("the app's role", () => {
  it("can read everything the check needs but can't write", async () => {
    await run(db.sql, "ok", NOW - HOUR_MS);
    await watch(db.sql, "kalshi_series", "KXCPI", NOW - 100 * DAY);
    await market(db.sql, { ticker: "KXCPI-26DEC-T0.3", ...OPEN });
    await expect(health()).resolves.toMatchObject({ items: [expect.objectContaining({ key: "KXCPI", due: 1 })] });

    await expect(
      db.asRole("eventlens_app", (sql) => sql.query("insert into collection_runs (collector, mode, trigger) values ('kalshi', 'incremental', 'local')")),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(db.asRole("eventlens_app", (sql) => sql.query("update watchlist set active = false"))).rejects.toMatchObject({ code: "42501" });
  });
});
