// Stage 1 of the signal's track record (docs/prereg/signal-track-record.md): what the store holds
// for a fair replay, from Kalshi data only. For every stored Fed decision event, as the front
// meeting from the previous stored decision to its own: its trading hours, the hours where its
// expected value E is usable, and the hours where the frozen signal could lean at all (a Kalshi
// move within reach of the jump size, lib/analytics/track-record.ts mayLean). No stock price is
// read for that: the rows are the regular session's top-of-hour times.
//
//   pnpm exec tsx --env-file-if-exists=.env.local --conditions=react-server scripts/track-record-inventory.ts [--skip-bars]
//
// Reads DATABASE_URL (the read-only app role) and TWELVE_DATA_API_KEY. Twelve Data: 8 credits,
// paced: SPY's daily bars for the trading calendar, and one 30-minute request per symbol (the six
// stocks and SPY) at the start of the span, to see the free plan serves bars that far back
// (--skip-bars leaves those 7 out). Prints counts and dates only, never a price, an E value, or a
// return.

import { parseArgs } from "node:util";
import { neon } from "@neondatabase/serverless";
import { computeChanges } from "@/lib/analytics/changes";
import { buildExpectedRows, type ResearchRow } from "@/lib/analytics/research";
import { mayLean, TRACK_RECORD } from "@/lib/analytics/track-record";
import { expectedAt, hourlyMarks, LOOKBACK_MS, Outcome } from "@/lib/expected/engine";
import { storedOutcome } from "@/lib/expected/history";
import { firstCloseOf } from "@/lib/expected/load";
import { mapEvent } from "@/lib/expected/mapping";
import { FED_DECISION } from "@/lib/expected/series";
import { readStoredHistory, readStoredOutcomes } from "@/lib/expected/store";
import { getApiKey, getTimeSeries, utcDate } from "@/lib/market-data/twelve-data";
import { httpSql } from "@/lib/store/sql";
import { meetingPeriods, newYorkHour, type FedEvent } from "@/lib/track-record/periods";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** The six watchlist stocks and the benchmark. */
const SYMBOLS = ["QQQ", "TLT", "JPM", "KRE", "XLF", "NVDA", "SPY"];
/** Twelve Data's free plan allows 8 requests a minute. */
const PACE_MS = 8_500;
/** A past window's stock bars start this far before it (lib/history/window.ts STOCK_HISTORY_MS). */
const BAR_MARGIN_MS = 100 * DAY_MS;
/** v0.17.0's simulated lean rates at a moment right after a Kalshi move (README, "Checking the signal by simulation"). */
const SIM_RATES = [
  { label: "no link (0 of 1,500)", rate: 0 },
  { label: "lead only, 90 days (3 of 100)", rate: 0.03 },
  { label: "lead only, 180 days (5 of 100)", rate: 0.05 },
  { label: "lead + same hour (52 of 100)", rate: 0.52 },
];

/** Periods count only if their decision was on or before this date (the last decision before the prereg). */
const INCLUDED_THROUGH = Date.parse("2026-11-30T00:00:00Z");
/** The lead-lag tests give no p-value with fewer sessions than this (lib/analytics/inference.ts). */
const MIN_SESSIONS = 8;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const day = (ms: number) => utcDate(ms);
const pct = (n: number, d: number) => (d === 0 ? "—" : `${((100 * n) / d).toFixed(0)}%`);

/** Top-of-hour stock observation times, 10:00–16:00 New York, on each trading date in [from, to). */
function sessionTimes(dates: number[], from: number, to: number): number[] {
  const times: number[] = [];
  for (const d of dates) for (let h = 10; h <= 16; h++) {
    const t = newYorkHour(d, h);
    if (t >= from && t < to) times.push(t);
  }
  return times;
}

/** The New York date of a time, as a key. */
const nyDate = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(t);

async function main(): Promise<number> {
  const { values: args } = parseArgs({ options: { "skip-bars": { type: "boolean", default: false } } });
  const url = process.env.DATABASE_URL?.trim();
  const apiKey = getApiKey();
  if (!url || !apiKey) {
    console.error("DATABASE_URL (the read-only eventlens_app role) and TWELVE_DATA_API_KEY must be set in .env.local.");
    return 1;
  }
  const sql = httpSql(neon(url), { timeoutMs: 60_000 });

  // ---- The stored Fed events and their periods ----
  const tickers = (
    await sql.query<{ event_ticker: string }>("select distinct event_ticker from kalshi_markets where event_ticker ~ $1 order by 1", [FED_DECISION.events.source])
  ).map((r) => r.event_ticker);
  const outcomesOf = new Map(await Promise.all(tickers.map(async (t) => [t, await readStoredOutcomes(sql, t)] as const)));
  const events: FedEvent[] = [];
  for (const t of tickers) {
    const decision = firstCloseOf(outcomesOf.get(t)!.map((o) => o.raw));
    if (decision !== null) events.push({ ticker: t, decision });
    else console.log(`${t}: no close time, left out`);
  }
  const all = meetingPeriods(events);
  const { skipped } = all;
  const periods = all.periods.filter((p) => p.to <= INCLUDED_THROUGH);
  const later = all.periods.filter((p) => p.to > INCLUDED_THROUGH);
  console.log(`Stored Fed decision events: ${events.length}; periods: ${all.periods.length}; starting none: ${skipped.map((s) => `${s.event} (${s.reason})`).join(", ")}`);
  console.log(`Included (decision on or before ${day(INCLUDED_THROUGH)}): ${periods.length}; decided later, left out: ${later.map((p) => p.event).join(", ")}`);
  if (periods.length === 0) return 1;

  // ---- Twelve Data: the trading calendar (1 credit) ----
  const spanStart = periods[0].from - TRACK_RECORD.windowDays * DAY_MS;
  const spy = await getTimeSeries("SPY", "1day", 5000, apiKey, { startDate: day(spanStart - BAR_MARGIN_MS) });
  const dates = spy.bars.map((b) => b.t);
  console.log(`Trading calendar: ${dates.length} SPY sessions, ${day(dates[0])} to ${day(dates.at(-1)!)}`);

  // ---- Each period, from Kalshi data only ----
  console.log(
    "\n| Event | Period (as-of) | Outcomes mapped | Trading hours | E usable in period | E usable, 90 days before | Hours that may lean | Of them, ≥ 8 sessions of E | Runs of those |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  const totals = { hours: 0, usable: 0, candidates: 0, eligible: 0, runs: 0, meetingsWithRuns: 0 };
  for (const p of periods) {
    const stored = outcomesOf.get(p.event)!;
    const mapping = mapEvent(stored.map((o) => o.raw), null);
    const windowStart = p.from - TRACK_RECORD.windowDays * DAY_MS;
    const times = sessionTimes(dates, windowStart, p.to);
    // A decision at row t is made at t + 5 min, and reads the front meeting then.
    const inPeriod = (t: number) => t + TRACK_RECORD.asOfDelayMs >= p.from && t + TRACK_RECORD.asOfDelayMs < p.to;
    let rows: ResearchRow[] = [];
    if (mapping.outcomes.length > 0) {
      const meta = new Map(stored.map((o) => [o.ticker, o]));
      const history = await readStoredHistory(sql, p.event, { from: windowStart - LOOKBACK_MS, to: p.to });
      const outcomes = mapping.outcomes.map((o) => {
        const m = meta.get(o.ticker)!;
        return new Outcome(storedOutcome({ ticker: o.ticker, value: o.value, openTime: m.openTime, closeTime: m.closeTime }, history));
      });
      const marks = expectedAt(outcomes, hourlyMarks(windowStart, p.to));
      rows = buildExpectedRows({ stock: times.map((t) => ({ t, value: 1 })), marks, resolution: "hourly" });
    }
    const { changes } = computeChanges(rows, TRACK_RECORD.scale);
    const periodRows = rows.filter((r) => inPeriod(r.t));
    const before = rows.filter((r) => r.t + TRACK_RECORD.asOfDelayMs < p.from);
    const usable = periodRows.filter((r) => r.exclusion === null).length;
    let candidates = 0;
    let eligible = 0;
    let runs = 0;
    let previous: ResearchRow | null = null;
    for (const r of periodRows) {
      const may = mayLean(changes, r, "hourly", TRACK_RECORD.threshold);
      if (may) candidates++;
      // Sessions with a usable E change in the window ending at this row: with fewer than 8, the signal holds (S2).
      const sessions = may ? new Set(changes.filter((c) => c.t <= r.t && c.t > r.t + TRACK_RECORD.asOfDelayMs - TRACK_RECORD.windowDays * DAY_MS).map((c) => nyDate(c.t))).size : 0;
      if (may && sessions >= MIN_SESSIONS) {
        eligible++;
        if (!(previous && r.step - previous.step === 1)) runs++;
        previous = r;
      } else previous = null;
    }
    const hours = mapping.outcomes.length > 0 ? periodRows.length : times.filter(inPeriod).length;
    totals.hours += hours;
    totals.usable += usable;
    totals.candidates += candidates;
    totals.eligible += eligible;
    totals.runs += runs;
    if (runs > 0) totals.meetingsWithRuns++;
    const mapped = mapping.outcomes.length > 0 ? `${mapping.outcomes.length} of ${stored.length}` : `0 of ${stored.length} (${mapping.problem ?? "unmapped"})`;
    console.log(
      `| ${p.event} | ${day(p.from)} → ${day(p.to)} | ${mapped} | ${hours} | ${usable} (${pct(usable, hours)}) | ${before.filter((r) => r.exclusion === null).length} of ${before.length} | ${candidates} | ${eligible} | ${runs} |`,
    );
  }
  console.log(
    `| **All ${periods.length}** | ${day(periods[0].from)} → ${day(periods.at(-1)!.to)} | | ${totals.hours} | ${totals.usable} (${pct(totals.usable, totals.hours)}) | | ${totals.candidates} | ${totals.eligible} | ${totals.runs} |`,
  );
  console.log(`Meetings with at least one run: ${totals.meetingsWithRuns} of ${periods.length}`);

  // ---- Plausible signals: runs × v0.17.0's lean rates ----
  console.log("\n| v0.17.0 lean rate | Onsets, 6 stocks (runs × 6 × rate) | Distinct onset hours (runs × rate to runs × (1 − (1 − rate)⁶)) |\n| --- | --- | --- |");
  for (const { label, rate } of SIM_RATES) {
    const onsets = totals.runs * 6 * rate;
    const low = totals.runs * rate;
    const high = totals.runs * (1 - (1 - rate) ** 6);
    console.log(`| ${label} | ${onsets.toFixed(0)} | ${low.toFixed(0)}–${high.toFixed(0)} |`);
  }

  // ---- Twelve Data: 30-minute bars at the start of the span (7 credits) ----
  if (args["skip-bars"]) return 0;
  const from = spanStart - BAR_MARGIN_MS;
  console.log(`\n30-minute bars requested for ${day(from)} to ${day(from + 14 * DAY_MS)} (the span's first bars):\n| Symbol | Bars | First | Last |\n| --- | --- | --- | --- |`);
  for (const symbol of SYMBOLS) {
    await sleep(PACE_MS);
    try {
      const { bars } = await getTimeSeries(symbol, "30min", 5000, apiKey, { startDate: day(from), endDate: day(from + 14 * DAY_MS) });
      console.log(`| ${symbol} | ${bars.length} | ${bars.length ? day(bars[0].t) : "—"} | ${bars.length ? day(bars.at(-1)!.t) : "—"} |`);
    } catch (err) {
      console.log(`| ${symbol} | failed: ${err instanceof Error ? err.name : "error"} | | |`);
    }
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    // A driver message can name the host: print the error's name and code only.
    const code = (err as { code?: unknown } | null)?.code;
    console.error(`failed: ${err instanceof Error ? err.name : "error"}${typeof code === "string" ? ` (${code})` : ""}`);
    process.exit(1);
  },
);
