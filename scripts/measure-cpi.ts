// Measures KXCPI's expected value for docs/prereg/kxcpi-rules.md: how many hours are out of order and
// whether to drop or repair them, each event's coverage, the gap to the exact-value markets
// (KXECONSTATCPI), and jump sizes. Kalshi's public API only: no database, no stock data, no secrets.
//
//   pnpm exec tsx --conditions=react-server scripts/measure-cpi.ts
//
// Takes several minutes (the collector's client sends at most 4 requests a second). Prints tickers,
// counts, shares, and gaps in points.

import { createKalshiApi } from "@/lib/collect/kalshi/api";
import { discoverMarkets, type DiscoveredMarket } from "@/lib/collect/kalshi/discover";
import { splitWindows, targetRange } from "@/lib/collect/kalshi/ranges";
import { coverageOf, CPI_RULES, CPI_SHUTDOWN, CPI_TICK, enoughCoverage, isTradingHour, reportedNumber } from "@/lib/expected/cpi";
import { expectedAt, hourlyMarks, Outcome } from "@/lib/expected/engine";
import { plainRepair, weightedRepair } from "@/lib/expected/isotonic";
import { ladderAt, mapLadder, type LadderContract, type LadderMark, type Repair } from "@/lib/expected/ladder";
import { closeBeforeRelease } from "@/lib/expected/releases";
import type { WatchItem } from "@/lib/store/watchlist";
import { microsToDollars } from "@/lib/store/units";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** The rules in docs/prereg/kxcpi-rules.md, section 1. */
const MAX_EXTRA_GAP = 0.01;
const MAX_JUMP_RATIO = 2;
const MIN_REPAIRED_HOURS = 100;
const HOURLY_JUMP = 0.01;
const DAILY_JUMP = 0.03;

const METHODS = { drop: undefined, plain: plainRepair, weighted: weightedRepair } satisfies Record<string, Repair | undefined>;
type Method = keyof typeof METHODS;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? NaN : (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
/** Rounded down, so a share just short of the minimum never reads as enough. */
const pct = (a: number, b: number) => (b === 0 ? "—" : `${Math.floor((100 * a) / b)}%`);

const api = createKalshiApi();
const item = (key: string): WatchItem => ({ id: 0, kind: "kalshi_series", key, intervals: ["60"], active: true, note: null, addedAt: 0, updatedAt: 0 });

async function list(series: string): Promise<Map<string, DiscoveredMarket[]>> {
  const found = await discoverMarkets(api, [item(series)]);
  if (!found.ok) throw new Error(`${series}: ${found.error.code}`);
  const events = new Map<string, DiscoveredMarket[]>();
  for (const m of found.data.markets) events.set(m.eventTicker, [...(events.get(m.eventTicker) ?? []), m]);
  return events;
}

async function outcome(m: DiscoveredMarket, value: number, closeTime: number): Promise<Outcome> {
  const range = targetRange(m, "60", Date.now());
  const candles = [];
  for (const w of range ? splitWindows(range, "60") : []) {
    let r = await api.getCandles(m.source, m.ticker, "60", w);
    // Moved to the archive since it was listed.
    if (!r.ok && r.error.code === "archived") r = await api.getCandles("historical", m.ticker, "60", w);
    if (!r.ok) throw new Error(`${m.ticker}: ${r.error.code}`);
    candles.push(...r.data.map((c) => ({ endTs: c.endTs, bid: microsToDollars(c.yesBid.close), ask: microsToDollars(c.yesAsk.close) })));
  }
  return new Outcome({ ticker: m.ticker, value, openTime: m.openTime ?? -Infinity, closeTime, candles, covered: [{ from: -8e15, to: 8e15 }], seed: null });
}

/** Changes between consecutive trading hours of one session, over the same strikes: whether either end was out of order, and the size. */
function hourlyChanges(marks: LadderMark[], bad: Set<number>) {
  const at = new Map(marks.map((m) => [m.t, m]));
  return marks.flatMap((m) => {
    const prev = at.get(m.t - HOUR_MS);
    if (!prev || !isTradingHour(m.t) || !isTradingHour(prev.t) || m.value === null || prev.value === null) return [];
    if (m.openSet.join(" ") !== prev.openSet.join(" ")) return [];
    return [{ repaired: bad.has(m.t) || bad.has(prev.t), size: Math.abs(m.value - prev.value) }];
  });
}

/** Changes between consecutive weekday 4 PM marks, over the same strikes. */
function dailyChanges(marks: LadderMark[]): number[] {
  const closes = marks.filter((m) => isTradingHour(m.t) && !isTradingHour(m.t + HOUR_MS));
  return closes.flatMap((m, i) => {
    const prev = closes[i - 1];
    if (!prev || m.value === null || prev.value === null || m.openSet.join(" ") !== prev.openSet.join(" ")) return [];
    return [Math.abs(m.value - prev.value)];
  });
}

/** Both expected values' changes over the same spans (hourly within a session, or 4 PM to 4 PM), and their levels' gap at each span's end. */
function pairedChanges(ladder: LadderMark[], exact: { t: number; value: number | null; openSet: string[] }[], daily: boolean) {
  const at = new Map(exact.map((m) => [m.t, m]));
  const ends = ladder.filter((m) => isTradingHour(m.t) && (!daily || !isTradingHour(m.t + HOUR_MS)));
  return ends.flatMap((m, i) => {
    const prev = ends[i - 1];
    const [e, f] = [at.get(m.t), prev && at.get(prev.t)];
    if (!prev || !e || !f || (!daily && m.t - prev.t !== HOUR_MS)) return [];
    if (m.value === null || prev.value === null || e.value === null || f.value === null) return [];
    if (m.openSet.join(" ") !== prev.openSet.join(" ") || e.openSet.join(" ") !== f.openSet.join(" ")) return [];
    return [{ ladder: m.value - prev.value, exact: e.value - f.value, level: Math.abs(m.value - e.value) }];
  });
}

async function main() {
  const events = await list("KXCPI");
  const exactEvents = await list("KXECONSTATCPI");
  const gaps = { normal: [] as number[], plain: [] as number[], weighted: [] as number[] };
  const jumps = { normal: [0, 0], plain: [0, 0], weighted: [0, 0] };
  const rows: string[] = [];
  const exactRows: string[] = [];
  const jumpRows: string[] = [];
  // Added after the first run: each expected value in the last hour, against the number CPI came out at.
  const last = { ladder: [] as number[], exact: [] as number[] };
  const sums: number[] = [];
  // Added on 2026-12-04, after the results: whether changes agree better than levels.
  const paired = { hourly: [] as ReturnType<typeof pairedChanges>, daily: [] as ReturnType<typeof pairedChanges> };
  const totals: Record<Method, number> = { drop: 0, plain: 0, weighted: 0 };
  const kept: Record<Method, number> = { drop: 0, plain: 0, weighted: 0 };
  let hoursTotal = 0;

  const closeOf = (ms: DiscoveredMarket[]) => Math.min(...ms.map((m) => closeBeforeRelease(m.eventTicker, m.closeTime ?? Infinity)));
  const sorted = [...events].map(([ticker, markets]) => ({ ticker, markets, end: closeOf(markets) })).sort((a, b) => a.end - b.end);
  for (const { ticker, markets, end } of sorted) {
    if (end > Date.now()) continue;
    const mapping = mapLadder(markets.map((m) => m.raw as LadderContract));
    const why = mapping.outcomes.length === 0 ? "unreadable" : markets.length < CPI_RULES.minStrikes ? `${markets.length} strikes` : CPI_SHUTDOWN.has(ticker) ? "shutdown month" : null;
    if (why) {
      rows.push(`| ${ticker} | ${markets.length} | left out: ${why} | | | |`);
      continue;
    }
    const byTicker = new Map(markets.map((m) => [m.ticker, m]));
    const outcomes: Outcome[] = [];
    for (const o of mapping.outcomes) {
      const m = byTicker.get(o.ticker)!;
      outcomes.push(await outcome(m, o.value, closeBeforeRelease(ticker, m.closeTime ?? Infinity)));
    }
    const opened = Math.min(...markets.map((m) => m.openTime ?? Infinity));
    const marks = hourlyMarks(Math.max(opened, end - CPI_RULES.coverageDays * DAY_MS), end - 1);
    const by = Object.fromEntries(Object.entries(METHODS).map(([k, repair]) => [k, ladderAt(outcomes, marks, CPI_TICK, repair)])) as Record<Method, LadderMark[]>;
    const bad = new Set(by.drop.filter((m) => m.missing === "out_of_order").map((m) => m.t));
    const cover = Object.fromEntries(Object.entries(by).map(([k, ms]) => [k, coverageOf(ms, opened, end)])) as Record<Method, ReturnType<typeof coverageOf>>;
    for (const k of Object.keys(METHODS) as Method[]) {
      totals[k] += cover[k].valid;
      if (enoughCoverage(cover[k])) kept[k]++;
    }
    hoursTotal += cover.drop.hours;
    rows.push(`| ${ticker} | ${markets.length} | ${cover.drop.hours} | ${pct(cover.drop.valid, cover.drop.hours)} | ${pct(cover.plain.valid, cover.plain.hours)} | ${pct(cover.weighted.valid, cover.weighted.hours)} |`);

    for (const c of hourlyChanges(by.drop, bad)) {
      jumps.normal[1]++;
      if (c.size >= HOURLY_JUMP - 1e-9) jumps.normal[0]++;
    }
    for (const k of ["plain", "weighted"] as const) {
      for (const c of hourlyChanges(by[k], bad).filter((x) => x.repaired)) {
        jumps[k][1]++;
        if (c.size >= HOURLY_JUMP - 1e-9) jumps[k][0]++;
      }
    }
    const counts = (k: Method) => {
      const hourly = hourlyChanges(by[k], bad);
      const daily = dailyChanges(by[k]);
      const n = (xs: number[], size: number) => xs.filter((x) => x >= size - 1e-9).length;
      return `${n(hourly.map((c) => c.size), HOURLY_JUMP)} of ${hourly.length} | ${n(daily, DAILY_JUMP)} of ${daily.length}`;
    };
    jumpRows.push(`| ${ticker} | ${counts("drop")} | ${counts("weighted")} |`);

    const text = reportedNumber(mapping.outcomes.map((o) => ({ value: Math.round(o.value * 100), result: byTicker.get(o.ticker)!.raw.result ?? null })));
    const reported = text === null ? null : Number(text.replace("−", "-").replace(/[^-\d.]/g, ""));
    const final = by.drop[by.drop.length - 1].value;
    if (reported !== null && final !== null) last.ladder.push(final - reported);

    const exact = exactEvents.get(ticker.replace("KXCPI", "KXECONSTATCPI"));
    if (!exact) continue;
    const exactOutcomes: Outcome[] = [];
    for (const m of exact) {
      const value = /^Exactly (-?\d+(?:\.\d+)?)%$/.exec(m.raw.yes_sub_title ?? "");
      if (!value) throw new Error(`${m.ticker}: unreadable label`);
      exactOutcomes.push(await outcome(m, Number(value[1]), m.closeTime ?? Infinity));
    }
    const exactMarks = expectedAt(exactOutcomes, marks);
    const exactFinal = exactMarks[exactMarks.length - 1].value;
    if (reported !== null && exactFinal !== null) last.exact.push(exactFinal - reported);
    for (const m of exactMarks) if (m.value !== null) sums.push(m.sumP!);
    paired.hourly.push(...pairedChanges(by.drop, exactMarks, false));
    paired.daily.push(...pairedChanges(by.drop, exactMarks, true));
    const eventGaps = { normal: [] as number[], plain: [] as number[], weighted: [] as number[] };
    marks.forEach((t, i) => {
      const e = exactMarks[i].value;
      if (e === null) return;
      const gap = (k: Method) => (by[k][i].value === null ? null : Math.abs(by[k][i].value! - e));
      if (!bad.has(t)) {
        const g = gap("drop");
        if (g !== null) eventGaps.normal.push(g);
      } else {
        eventGaps.plain.push(gap("plain")!);
        eventGaps.weighted.push(gap("weighted")!);
      }
    });
    for (const k of ["normal", "plain", "weighted"] as const) gaps[k].push(...eventGaps[k]);
    const show = (xs: number[]) => (xs.length === 0 ? "—" : median(xs).toFixed(3));
    exactRows.push(`| ${ticker} | ${eventGaps.normal.length} | ${show(eventGaps.normal)} | ${eventGaps.weighted.length} | ${show(eventGaps.plain)} | ${show(eventGaps.weighted)} |`);
  }

  console.log("\n## Coverage (share of trading hours with an expected value)\n\n| Event | Strikes | Trading hours | Drop | Plain repair | Weighted repair |\n| --- | --- | --- | --- | --- | --- |");
  console.log(rows.join("\n"));
  console.log(`| **All** | | ${hoursTotal} | ${pct(totals.drop, hoursTotal)} | ${pct(totals.plain, hoursTotal)} | ${pct(totals.weighted, hoursTotal)} |`);
  console.log(`\nEvents with enough coverage: drop ${kept.drop}, plain ${kept.plain}, weighted ${kept.weighted}`);
  console.log("\n## Gap to the exact-value markets (median, points)\n\n| Event | Normal hours | Gap | Out-of-order hours | Gap, plain | Gap, weighted |\n| --- | --- | --- | --- | --- | --- |");
  console.log(exactRows.join("\n"));
  console.log(`| **All** | ${gaps.normal.length} | ${median(gaps.normal).toFixed(4)} | ${gaps.weighted.length} | ${median(gaps.plain).toFixed(4)} | ${median(gaps.weighted).toFixed(4)} |`);
  const mean = (xs: number[]) => (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(3);
  console.log(`\nLast hour minus the reported number (mean): ladder ${mean(last.ladder)} over ${last.ladder.length} events, exact-value ${mean(last.exact)} over ${last.exact.length}`);
  console.log(`Exact-value chances add up to (median): ${median(sums).toFixed(2)}`);
  console.log("\n## Changes against levels (both expected values, median gap in points)\n\n| Spans | n | Level gap | Change gap | Same direction | Opposite | No change |\n| --- | --- | --- | --- | --- | --- | --- |");
  for (const [name, all, size] of [["Hourly", paired.hourly, HOURLY_JUMP], ["Daily", paired.daily, DAILY_JUMP]] as const) {
    for (const [label, xs] of [["all", all], [`jumps of ${size} or more`, all.filter((c) => Math.abs(c.ladder) >= size - 1e-9)]] as const) {
      const same = xs.filter((c) => c.ladder * c.exact > 0).length;
      const opposite = xs.filter((c) => c.ladder * c.exact < 0).length;
      console.log(`| ${name}, ${label} | ${xs.length} | ${median(xs.map((c) => c.level)).toFixed(4)} | ${median(xs.map((c) => Math.abs(c.ladder - c.exact))).toFixed(4)} | ${same} | ${opposite} | ${xs.length - same - opposite} |`);
    }
  }
  const rate = ([a, b]: number[]) => a / b;
  console.log(`\nHourly jumps of ${HOURLY_JUMP} or more: normal ${jumps.normal.join(" of ")}, plain ${jumps.plain.join(" of ")}, weighted ${jumps.weighted.join(" of ")}`);
  console.log("\n## Jumps per event\n\n| Event | Drop: hourly | Drop: daily | Weighted: hourly | Weighted: daily |\n| --- | --- | --- | --- | --- |");
  console.log(jumpRows.join("\n"));

  const enough = gaps.weighted.length >= MIN_REPAIRED_HOURS;
  const accurate = median(gaps.weighted) <= median(gaps.normal) + MAX_EXTRA_GAP;
  const steady = rate(jumps.weighted) <= MAX_JUMP_RATIO * rate(jumps.normal);
  console.log(`\n## Decision\n\nenough hours: ${enough}; accurate: ${accurate}; no false jumps: ${steady} (${(rate(jumps.weighted) / rate(jumps.normal)).toFixed(2)}×)`);
  console.log(`=> ${enough && accurate && steady ? "weighted repair" : "drop"}`);
  console.log(`\n${api.requests} Kalshi requests`);
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
