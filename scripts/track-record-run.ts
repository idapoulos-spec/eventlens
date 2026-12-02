// Stage 2 of the signal's track record: the one real run (docs/prereg/signal-track-record.md).
//
//   pnpm exec tsx --env-file-if-exists=.env.local --conditions=react-server scripts/track-record-run.ts
//
// Reads DATABASE_URL (the read-only app role) and TWELVE_DATA_API_KEY. Twelve Data: about 28
// credits, paced at 5 a minute: each of the 7 symbols' 30-minute bars (paged) and daily bars over
// the span, held in memory only, never written to disk or the database. Any failed request or
// any problem in the bars stops the run before any statistic (exit 2): that doesn't count as the
// run, and it can be run again. Otherwise it replays all 29 periods once and writes
// lib/track-record/results-v1.json, and refuses to run again once that file exists. Prints
// counts, dates, and the aggregate verdict only, never a price or a return.

import { execSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { replayPeriod, scoredOnsets, TRACK_RECORD, type Moment } from "@/lib/analytics/track-record";
import { scoreTrackRecord, type ScoredOnset } from "@/lib/analytics/track-record-stats";
import { LOOKBACK_MS } from "@/lib/expected/engine";
import { firstCloseOf } from "@/lib/expected/load";
import { FED_DECISION } from "@/lib/expected/series";
import { readStoredHistory, readStoredOutcomes } from "@/lib/expected/store";
import { LIVE } from "@/lib/fetch-cache";
import { getApiKey, normalizeSeries, twelveGet, utcDate } from "@/lib/market-data/twelve-data";
import type { RawTimeSeries, StockBar } from "@/lib/market-data/types";
import { httpSql } from "@/lib/store/sql";
import { checkBars } from "@/lib/track-record/checks";
import { meetingPeriods, type FedEvent } from "@/lib/track-record/periods";
import { benchmarkSide, eventPeriod, stockSide, type Bars, type EventData } from "@/lib/track-record/replay";
import { momentCounts, signalList, type TrackRecordResults } from "@/lib/track-record/results";

const RESULTS = "lib/track-record/results-v1.json";
const PREREG = { file: "docs/prereg/signal-track-record.md", commit: "e78f21e" };
const DAY_MS = 24 * 60 * 60 * 1000;
/** The prereg's 29 included periods, by event, oldest first: the run stops if the store gives any other list. */
const INCLUDED = [
  "FEDDECISION-23JUN", "FEDDECISION-23JUL", "FEDDECISION-23SEP", "FEDDECISION-23NOV", "FEDDECISION-23DEC",
  "FEDDECISION-24JAN", "FEDDECISION-24JAN31", "FEDDECISION-24MAR20", "FEDDECISION-24MAY", "FEDDECISION-24JUN",
  "FEDDECISION-24JUL", "FEDDECISION-24SEP", "FEDDECISION-24NOV", "KXFEDDECISION-24DEC", "KXFEDDECISION-25JAN",
  "KXFEDDECISION-25MAR", "KXFEDDECISION-25MAY", "KXFEDDECISION-25JUN", "KXFEDDECISION-25JUL", "KXFEDDECISION-25SEP",
  "KXFEDDECISION-25OCT", "KXFEDDECISION-25DEC", "KXFEDDECISION-26JAN", "KXFEDDECISION-26MAR", "KXFEDDECISION-26APR",
  "KXFEDDECISION-26JUN", "KXFEDDECISION-26JUL", "KXFEDDECISION-26SEP", "KXFEDDECISION-26OCT",
];
const INCLUDED_THROUGH = Date.parse("2026-11-30T00:00:00Z");
const STOCKS = ["QQQ", "TLT", "JPM", "KRE", "XLF", "NVDA"];
const BENCHMARK = "SPY";
/** The bars' span: 100 days before the first period, through the 8th session after the last decision (2026-10-28). */
const SPAN = { from: "2023-01-23", to: "2026-11-07" };
// 12 s, not 8.5: at 8.5 s the first attempt (2026-12-01) got a 429 on its 21st request and stopped before any statistic.
const PACE_MS = 12_000;
const TIMEOUT_MS = 60_000;
const MAX_PAGES = 6;

const log = (line: string) => console.log(`[track-record] ${line}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let requests = 0;
async function series(symbol: string, interval: "30min" | "1day", startDate: string, endDate: string, apiKey: string): Promise<StockBar[]> {
  if (requests > 0) await sleep(PACE_MS);
  requests++;
  const raw = await twelveGet<RawTimeSeries>(
    "/time_series",
    { symbol, interval, outputsize: "5000", timezone: "UTC", start_date: startDate, end_date: endDate },
    apiKey,
    LIVE,
    TIMEOUT_MS,
  );
  return normalizeSeries(raw, interval).bars;
}

/** A symbol's 30-minute bars over the span, paged back from its end (each page is the latest 5,000 before its end date), and its daily bars. */
async function fetchBars(symbol: string, apiKey: string): Promise<Bars> {
  const end = utcDate(Date.parse(`${SPAN.to}T00:00:00Z`) + DAY_MS);
  const byT = new Map<number, StockBar>();
  let pageEnd = end;
  for (let page = 0; page < MAX_PAGES; page++) {
    const bars = await series(symbol, "30min", SPAN.from, pageEnd, apiKey);
    const before = byT.size;
    for (const b of bars) byT.set(b.t, b);
    if (bars.length < 5000 || byT.size === before) break;
    // The next page ends the day after this page's first bar, so the pages overlap rather than leave a gap.
    pageEnd = utcDate(bars[0].t + DAY_MS);
  }
  const daily = await series(symbol, "1day", SPAN.from, end, apiKey);
  return { halfHourly: [...byT.values()].sort((a, b) => a.t - b.t), daily };
}

async function main(): Promise<number> {
  if (existsSync(RESULTS)) {
    log(`${RESULTS} exists: the run has been done once already.`);
    return 1;
  }
  if (execSync("git status --porcelain", { encoding: "utf8" }).trim() !== "") {
    log("The working tree has changes: commit first, so the results name the code that ran.");
    return 1;
  }
  const code = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  execSync(`git merge-base --is-ancestor ${PREREG.commit} HEAD`);
  const url = process.env.DATABASE_URL?.trim();
  const apiKey = getApiKey();
  if (!url || !apiKey) {
    log("DATABASE_URL (the read-only app role) and TWELVE_DATA_API_KEY must be set in .env.local.");
    return 1;
  }
  const sql = httpSql(neon(url), { timeoutMs: 60_000 });

  // ---- The store: the periods and their events ----
  const tickers = (
    await sql.query<{ event_ticker: string }>("select distinct event_ticker from kalshi_markets where event_ticker ~ $1 order by 1", [FED_DECISION.events.source])
  ).map((r) => r.event_ticker);
  const outcomes = new Map(await Promise.all(tickers.map(async (t) => [t, await readStoredOutcomes(sql, t)] as const)));
  const events: FedEvent[] = tickers.flatMap((t) => {
    const decision = firstCloseOf(outcomes.get(t)!.map((o) => o.raw));
    return decision === null ? [] : [{ ticker: t, decision }];
  });
  const periods = meetingPeriods(events).periods.filter((p) => p.to <= INCLUDED_THROUGH);
  if (periods.map((p) => p.event).join() !== INCLUDED.join()) {
    log(`The store's periods aren't the prereg's 29: ${periods.length} found. Stopping.`);
    return 2;
  }
  const eventData = new Map<string, EventData>();
  for (const p of periods) {
    const history = await readStoredHistory(sql, p.event, { from: p.from - (TRACK_RECORD.windowDays + 10) * DAY_MS - LOOKBACK_MS, to: p.to });
    eventData.set(p.event, { ticker: p.event, outcomes: outcomes.get(p.event)!, history });
  }
  log(`store: ${periods.length} periods, ${periods[0].event} to ${periods.at(-1)!.event}`);

  // ---- Twelve Data, in memory only ----
  const bars: Record<string, Bars> = {};
  for (const symbol of [BENCHMARK, ...STOCKS]) {
    try {
      bars[symbol] = await fetchBars(symbol, apiKey);
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      log(`${symbol}: request failed (${err instanceof Error ? err.name : "error"}${code !== undefined ? ` ${String(code)}` : ""}). Stopping before any statistic; this isn't the run.`);
      return 2;
    }
    log(`${symbol}: ${bars[symbol].halfHourly.length} 30-minute bars, ${bars[symbol].daily.length} daily bars (${requests} requests so far)`);
  }
  const problems = checkBars(BENCHMARK, bars, SPAN.from, SPAN.to);
  if (problems.length > 0) {
    log(`${problems.length} problems in the bars. Stopping before any statistic; this isn't the run.`);
    for (const p of problems.slice(0, 40)) log(`  ${p.symbol} ${p.kind} ${p.date}`);
    return 2;
  }
  log("bars complete: every session in the span, every half hour, no jump over 40%");

  // ---- The one run ----
  const spy = benchmarkSide(BENCHMARK, bars[BENCHMARK]);
  const moments: Moment[] = [];
  const onsets: (ScoredOnset & { t: number })[] = [];
  for (const symbol of STOCKS) {
    const stock = stockSide(bars[symbol]);
    let count = 0;
    for (const p of periods) {
      const m = replayPeriod(eventPeriod(p, eventData.get(p.event)!, stock.hourly), spy.hourly);
      moments.push(...m);
      const scored = scoredOnsets(m, symbol, stock.series, spy.series);
      const times = m.filter((x) => x.onset).map((x) => x.t);
      scored.forEach((s, i) => onsets.push({ ...s, t: times[i] }));
      count += scored.length;
    }
    log(`${symbol}: replayed, ${count} onsets`);
  }
  const score = scoreTrackRecord(onsets, TRACK_RECORD.horizons);
  const results: TrackRecordResults = {
    version: 1,
    prereg: PREREG,
    code,
    ranAt: new Date().toISOString(),
    scope: {
      events: periods.map((p) => p.event),
      from: new Date(periods[0].from).toISOString(),
      to: new Date(periods.at(-1)!.to).toISOString(),
      stocks: STOCKS,
      benchmark: BENCHMARK,
      settings: "90-day window, hourly, market-adjusted returns, SPY, the event's expected rate change with a 0.5 bp jump size, 999 draws",
    },
    data: {
      bars: Object.fromEntries(Object.entries(bars).map(([s, b]) => [s, { halfHourly: b.halfHourly.length, daily: b.daily.length }])),
      requests,
    },
    moments: momentCounts(moments),
    score,
    signals: signalList(onsets),
  };
  writeFileSync(RESULTS, `${JSON.stringify(results, null, 2)}\n`);
  log(`wrote ${RESULTS}: ${score.onsets} scored onsets from ${score.onsetHours} onset hours in ${score.meetings} meetings (${score.buys} Buy, ${score.sells} Sell, ${score.unscored} unscored); verdict ${score.verdict}`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    // A driver message can name the host: print the error's name and code only.
    const code = (err as { code?: unknown } | null)?.code;
    console.error(`[track-record] failed: ${err instanceof Error ? err.name : "error"}${typeof code === "string" ? ` (${code})` : ""}`);
    process.exit(1);
  },
);
