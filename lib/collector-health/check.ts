// Whether the Kalshi collector is still filling the data store: when its last successful run
// finished, and whether each watched Kalshi item's markets that are open, or closed within the
// window, have coverage reaching the window's start. Reads only, so it runs as eventlens_app
// (SELECT only). What a market should have comes from the collector's own targetRange, so the check
// and the collector agree. Long-closed markets aren't checked: gaps in them are the collector's to
// report (a `partial` run) and repair, not a sign it stopped. Times are milliseconds since the epoch.

import { KALSHI_PERIODS, targetRange, type MarketTimes } from "@/lib/collect/kalshi/ranges";
import { seriesId } from "@/lib/collect/kalshi/store";
import type { KalshiPeriod, RunStatus, WatchKind } from "@/lib/store/schema";
import type { Sql } from "@/lib/store/sql";
import { readWatchlist, type WatchItem } from "@/lib/store/watchlist";

// ---- Runs ----

export interface RunInfo {
  id: number;
  status: RunStatus;
  startedAt: number;
  /** Null while it runs. */
  finishedAt: number | null;
  /** The run's own fixed wording (collection_runs.error), or null. */
  error: string | null;
}

export interface KalshiRuns {
  /** The latest Kalshi run, whatever its status. */
  latest: RunInfo | null;
  /** The Kalshi run that finished `ok` most recently, in any mode, however it was started. */
  lastOk: RunInfo | null;
}

interface RunRow {
  which: "latest" | "ok";
  id: number;
  status: RunStatus;
  started_at: Date;
  finished_at: Date | null;
  error: string | null;
}

/** The latest Kalshi run and the last successful one, in one query. */
export async function readKalshiRuns(sql: Sql): Promise<KalshiRuns> {
  const rows = await sql.query<RunRow>(
    `(select 'latest' as which, id, status, started_at, finished_at, error from collection_runs
       where collector = 'kalshi' order by id desc limit 1)
     union all
     (select 'ok' as which, id, status, started_at, finished_at, error from collection_runs
       where collector = 'kalshi' and status = 'ok' order by finished_at desc limit 1)`,
  );
  const info = (which: RunRow["which"]): RunInfo | null => {
    const row = rows.find((r) => r.which === which);
    if (!row) return null;
    return {
      id: row.id,
      status: row.status,
      startedAt: row.started_at.getTime(),
      finishedAt: row.finished_at ? row.finished_at.getTime() : null,
      error: row.error,
    };
  };
  return { latest: info("latest"), lastOk: info("ok") };
}

// ---- Watched markets ----

export type KalshiWatchKind = Exclude<WatchKind, "stock">;
const KALSHI_KINDS: readonly WatchKind[] = ["kalshi_series", "kalshi_event", "kalshi_market"];

export interface StoredMarket extends MarketTimes {
  ticker: string;
  eventTicker: string;
  seriesTicker: string;
}

interface MarketRow {
  ticker: string;
  event_ticker: string;
  series_ticker: string;
  open_time: Date | null;
  close_time: Date | null;
  settlement_ts: Date | null;
}

const ms = (d: Date | null) => (d ? d.getTime() : null);

/** The stored markets any of `items` names: a series by series_ticker, an event by event_ticker, a market by ticker. */
async function readMarkets(sql: Sql, items: WatchItem[]): Promise<StoredMarket[]> {
  const keys = (kind: WatchKind) => items.filter((i) => i.kind === kind).map((i) => i.key);
  const rows = await sql.query<MarketRow>(
    `select ticker, event_ticker, series_ticker, open_time, close_time, settlement_ts from kalshi_markets
      where series_ticker = any($1::text[]) or event_ticker = any($2::text[]) or ticker = any($3::text[])
      order by ticker`,
    [keys("kalshi_series"), keys("kalshi_event"), keys("kalshi_market")],
  );
  return rows.map((r) => ({
    ticker: r.ticker,
    eventTicker: r.event_ticker,
    seriesTicker: r.series_ticker,
    openTime: ms(r.open_time),
    closeTime: ms(r.close_time),
    settlementTs: ms(r.settlement_ts),
  }));
}

/** Where the coverage of each of `tickers`' periods ends, by seriesId (lib/collect/kalshi/store.ts). */
async function readCoverageEnds(sql: Sql, tickers: string[]): Promise<Map<string, number>> {
  if (!tickers.length) return new Map();
  const rows = await sql.query<{ series_key: string; interval: string; until: Date }>(
    `select series_key, interval, max(upper(covered)) as until from fetch_coverage
      where source = 'kalshi' and series_key = any($1::text[])
      group by series_key, interval`,
    [tickers],
  );
  return new Map(rows.map((r) => [seriesId(r.series_key, r.interval), r.until.getTime()]));
}

function names(item: WatchItem, market: StoredMarket): boolean {
  if (item.kind === "kalshi_series") return market.seriesTicker === item.key;
  if (item.kind === "kalshi_event") return market.eventTicker === item.key;
  return market.ticker === item.key;
}

/**
 * Whether a market's `period` candles must be covered up to the window's start (`now − windowMs`):
 * what the collector fetches for it (targetRange) began before then and runs past it. That is, it's
 * open, or it closed within the window, and it opened before the window.
 */
export function isDue(market: MarketTimes, period: KalshiPeriod, now: number, windowMs: number): boolean {
  const target = targetRange(market, period, now);
  const start = now - windowMs;
  return target !== null && target.from < start && target.to > start;
}

// ---- The check ----

export interface ItemHealth {
  kind: KalshiWatchKind;
  key: string;
  addedAt: number;
  /** Stored markets the item names. */
  markets: number;
  /** Of them, the markets due for at least one of the item's periods. */
  due: number;
  /** Due markets whose coverage of a due period ends before the window's start, or was never recorded. By ticker. */
  behind: string[];
}

export interface CollectorHealth {
  checkedAt: number;
  windowMs: number;
  runs: KalshiRuns;
  /** Each active Kalshi watchlist item, by kind then key. */
  items: ItemHealth[];
}

/** What the store says about the collector at `now`: four small reads. */
export async function readCollectorHealth(sql: Sql, { now, windowMs }: { now: number; windowMs: number }): Promise<CollectorHealth> {
  const runs = await readKalshiRuns(sql);
  const watched = (await readWatchlist(sql)).filter((i) => KALSHI_KINDS.includes(i.kind));
  const markets = watched.length ? await readMarkets(sql, watched) : [];

  const checks = watched.map((item) => {
    const periods = KALSHI_PERIODS.filter((p) => item.intervals.includes(p));
    const named = markets.filter((m) => names(item, m));
    const due = named.flatMap((m) => {
      const duePeriods = periods.filter((p) => isDue(m, p, now, windowMs));
      return duePeriods.length ? [{ ticker: m.ticker, periods: duePeriods }] : [];
    });
    return { item, named: named.length, due };
  });

  const dueTickers = [...new Set(checks.flatMap((c) => c.due.map((d) => d.ticker)))];
  const ends = await readCoverageEnds(sql, dueTickers);
  const start = now - windowMs;

  const items = checks.map(({ item, named, due }) => ({
    kind: item.kind as KalshiWatchKind,
    key: item.key,
    addedAt: item.addedAt,
    markets: named,
    due: due.length,
    behind: due.filter((d) => d.periods.some((p) => (ends.get(seriesId(d.ticker, p)) ?? -Infinity) < start)).map((d) => d.ticker),
  }));
  return { checkedAt: now, windowMs, runs, items };
}

/**
 * - current: every due market is covered past the window's start.
 * - behind: some due market isn't.
 * - nothing open: markets are stored, but none is due.
 * - no markets: none stored, though the item was added before the window.
 * - new: none stored yet, and the item was added within the window.
 */
export type ItemState = "current" | "behind" | "nothing open" | "no markets" | "new";

export interface ItemAssessment extends ItemHealth {
  state: ItemState;
}

export interface Assessment {
  status: "fresh" | "stale";
  checkedAt: number;
  windowMs: number;
  runs: KalshiRuns;
  /** Whether the last successful run finished within the window. */
  runCurrent: boolean;
  items: ItemAssessment[];
}

const STALE_STATES: readonly ItemState[] = ["behind", "no markets"];

function itemState(item: ItemHealth, start: number): ItemState {
  if (item.behind.length) return "behind";
  if (item.markets === 0) return item.addedAt < start ? "no markets" : "new";
  return item.due === 0 ? "nothing open" : "current";
}

/** Stale if the last successful run finished before the window, or any watched item is behind or has no markets. Pure. */
export function assess(health: CollectorHealth): Assessment {
  const start = health.checkedAt - health.windowMs;
  const finished = health.runs.lastOk?.finishedAt ?? null;
  const runCurrent = finished !== null && finished >= start;
  const items = health.items.map((item) => ({ ...item, state: itemState(item, start) }));
  const stale = !runCurrent || items.some((i) => STALE_STATES.includes(i.state));
  return { status: stale ? "stale" : "fresh", checkedAt: health.checkedAt, windowMs: health.windowMs, runs: health.runs, runCurrent, items };
}
