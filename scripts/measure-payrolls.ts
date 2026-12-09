// Measures KXPAYROLLS's expected value for docs/prereg/kxpayrolls-rules.md: when each event closed
// against its release, out-of-order hours and whether to drop or repair them, each event's coverage,
// the jump sizes, how much the ladder's ends matter, and the cross-checks (the last hour against the
// reported number, and the KXUSNFP ladder). Kalshi's public API only: no database, no stock data, no
// secrets. The choices follow the rules fixed in the doc before this script first ran. A second
// analysis, added after the first run, shows what changes when hours with no quote at all have no
// value: the rule adopted on 2026-12-07 (section 3). Each event is checked to give the same values
// under the app's own rule (ladderAt's needsQuote).
//
//   pnpm exec tsx --conditions=react-server scripts/measure-payrolls.ts            # everything
//   pnpm exec tsx --conditions=react-server scripts/measure-payrolls.ts --example  # the doc's worked example only
//
// Takes several minutes (the collector's client sends at most 4 requests a second). Prints tickers,
// counts, shares, and values in thousands of jobs.

import { createKalshiApi } from "@/lib/collect/kalshi/api";
import { discoverMarkets, type DiscoveredMarket } from "@/lib/collect/kalshi/discover";
import { splitWindows, targetRange } from "@/lib/collect/kalshi/ranges";
import { isTradingHour, type Coverage } from "@/lib/expected/cpi";
import { hourlyMarks, Outcome } from "@/lib/expected/engine";
import { plainRepair, weightedRepair } from "@/lib/expected/isotonic";
import { ladderAt, nearCertain, openRungs, type LadderMark, type Repair } from "@/lib/expected/ladder";
import {
  enoughPayrollsCoverage,
  JUMP_RULES,
  mapPayrolls,
  PAYROLLS_RULES,
  PAYROLLS_SHUTDOWN,
  PAYROLLS_TICK,
  payrollsBuckets,
  payrollsCoverage,
  repeatEndGaps,
  REPAIR_BARS,
  reportedThousands,
  type PayrollsContract,
} from "@/lib/expected/payrolls";
import { closeBeforeRelease } from "@/lib/expected/releases";
import type { WatchItem } from "@/lib/store/watchlist";
import { microsToDollars } from "@/lib/store/units";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const EPS = 1e-9;

const METHODS = { drop: undefined, plain: plainRepair, weighted: weightedRepair } satisfies Record<string, Repair | undefined>;
type Method = keyof typeof METHODS;
const METHOD_NAMES = Object.keys(METHODS) as Method[];

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? NaN : (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
const mean = (xs: number[]) => (xs.length === 0 ? NaN : xs.reduce((s, x) => s + x, 0) / xs.length);
/** Rounded down, so a share just short of a minimum never reads as enough. */
const pct = (a: number, b: number) => (b === 0 ? "—" : `${Math.floor((100 * a) / b)}%`);
const k = (x: number, digits = 1) => (Number.isFinite(x) ? x.toFixed(digits) : "—");
const et = (t: number | null) =>
  t === null || !Number.isFinite(t)
    ? "—"
    : new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const etDate = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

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

/** When an event's expected value stops: the earliest close, capped at the release (releases.ts). */
const endOf = (ticker: string, markets: DiscoveredMarket[]) => Math.min(...markets.map((m) => closeBeforeRelease(ticker, m.closeTime ?? Infinity)));

/** Every strike's history, from a mapping's outcomes (values in thousands). */
async function outcomesOf(ticker: string, markets: DiscoveredMarket[], strikes: { ticker: string; value: number }[]): Promise<Outcome[]> {
  const byTicker = new Map(markets.map((m) => [m.ticker, m]));
  const outcomes: Outcome[] = [];
  for (const s of strikes) {
    const m = byTicker.get(s.ticker)!;
    outcomes.push(await outcome(m, s.value, closeBeforeRelease(ticker, m.closeTime ?? Infinity)));
  }
  return outcomes;
}

const sameStrikes = (a: LadderMark, b: LadderMark) => a.openSet.join(" ") === b.openSet.join(" ");

interface Change {
  t: number;
  size: number;
  /** Either end was an out-of-order hour (so a repair gave it its value). */
  repaired: boolean;
}

/** Changes between consecutive trading hours of one session, over the same strikes. */
function hourlyChanges(marks: LadderMark[], bad: Set<number>): Change[] {
  const at = new Map(marks.map((m) => [m.t, m]));
  return marks.flatMap((m) => {
    const prev = at.get(m.t - HOUR_MS);
    if (!prev || !isTradingHour(m.t) || !isTradingHour(prev.t) || m.value === null || prev.value === null || !sameStrikes(m, prev)) return [];
    return [{ t: m.t, size: Math.abs(m.value - prev.value), repaired: bad.has(m.t) || bad.has(prev.t) }];
  });
}

/** The weekday 4 PM marks: the daily results' rows. */
const dailyRows = (marks: LadderMark[]) => marks.filter((m) => isTradingHour(m.t) && !isTradingHour(m.t + HOUR_MS));

/** Changes between consecutive daily rows, over the same strikes. */
function dailyChanges(marks: LadderMark[], bad: Set<number>): Change[] {
  const rows = dailyRows(marks);
  return rows.flatMap((m, i) => {
    const prev = rows[i - 1];
    if (!prev || m.value === null || prev.value === null || !sameStrikes(m, prev)) return [];
    return [{ t: m.t, size: Math.abs(m.value - prev.value), repaired: bad.has(m.t) || bad.has(prev.t) }];
  });
}

const jumpsOf = (changes: Change[], size: number) => changes.filter((c) => c.size >= size - EPS).length;

/** Daily rows with no jump of `size` within JUMP_RULES.quietWindow rows of them (the first row has no interval, so it never counts). */
function quietDays(marks: LadderMark[], bad: Set<number>, size: number): number {
  const rows = dailyRows(marks);
  const index = new Map(rows.map((m, i) => [m.t, i]));
  const jumps = dailyChanges(marks, bad)
    .filter((c) => c.size >= size - EPS)
    .map((c) => index.get(c.t)!);
  return rows.filter((_, i) => i >= 1 && jumps.every((j) => Math.abs(i - j) > JUMP_RULES.quietWindow)).length;
}

/** Both expected values' changes over the same spans (hourly within a session, or 4 PM to 4 PM), and their levels' gap at each span's end. */
function pairedChanges(ladder: LadderMark[], other: LadderMark[], daily: boolean) {
  const at = new Map(other.map((m) => [m.t, m]));
  const ends = ladder.filter((m) => isTradingHour(m.t) && (!daily || !isTradingHour(m.t + HOUR_MS)));
  return ends.flatMap((m, i) => {
    const prev = ends[i - 1];
    const [e, f] = [at.get(m.t), prev && at.get(prev.t)];
    if (!prev || !e || !f || (!daily && m.t - prev.t !== HOUR_MS)) return [];
    if (m.value === null || prev.value === null || e.value === null || f.value === null) return [];
    if (!sameStrikes(m, prev) || !sameStrikes(e, f)) return [];
    return [{ ladder: m.value - prev.value, other: e.value - f.value, level: Math.abs(m.value - e.value) }];
  });
}

// ---- The worked example (section 1) ----

async function example() {
  const ticker = "KXPAYROLLS-26SEP";
  const markets = (await list("KXPAYROLLS")).get(ticker);
  if (!markets) throw new Error(`${ticker}: not listed`);
  const mapping = mapPayrolls(markets.map((m) => m.raw as PayrollsContract));
  if (mapping.outcomes.length === 0) throw new Error(`${ticker}: strikes unreadable`);
  const outcomes = await outcomesOf(ticker, markets, mapping.outcomes);
  // 4 PM New York time on Oct 1, 2026, the last trading hour before the release; else the latest earlier one with a value.
  let t = Date.parse("2026-10-01T20:00:00Z");
  let m = ladderAt(outcomes, [t], PAYROLLS_TICK, undefined, repeatEndGaps)[0];
  while (m.value === null) {
    do t -= HOUR_MS;
    while (!isTradingHour(t));
    m = ladderAt(outcomes, [t], PAYROLLS_TICK, undefined, repeatEndGaps)[0];
  }
  const value = new Map(outcomes.map((o) => [o.history.ticker, o.history.value]));
  const strikes = m.openSet.map((s) => value.get(s)!);
  const ends = repeatEndGaps(strikes)!;
  console.log(`\n## Worked example: ${ticker} at ${et(t)}\n\nEnd steps: ${ends.below} below, ${ends.above} above (thousands)\n`);
  console.log("| Strike (thousands) | Chance above |\n| --- | --- |");
  strikes.forEach((s, i) => console.log(`| ${s} | ${m.p![i].toFixed(3)} |`));
  console.log("\n| Reported number (thousands) | Chance | Counts as | Chance × counts as |\n| --- | --- | --- | --- |");
  for (const b of payrollsBuckets(strikes, m.p!, ends)) {
    const range = b.above === null ? `${b.upTo} or less` : b.upTo === null ? `above ${b.above}` : `${b.above + 1} to ${b.upTo}`;
    console.log(`| ${range} | ${b.chance.toFixed(3)} | ${b.countsAs} | ${(b.chance * b.countsAs).toFixed(2)} |`);
  }
  const clamp = ladderAt(outcomes, [t], PAYROLLS_TICK)[0].value!;
  console.log(`\nE = ${m.value!.toFixed(2)} thousand. With CPI's rule (past an end counts as the end): ${clamp.toFixed(2)}.`);
  console.log(`\n${api.requests} Kalshi requests`);
}

// ---- Everything else (sections 2–6) ----

interface Studied {
  ticker: string;
  strikes: number;
  opened: number;
  end: number;
  marks: number[];
  /** With the ends repeated, under each method. */
  by: Record<Method, LadderMark[]>;
  /** With CPI's ends (past an end counts as the end), under each method: the sensitivity check. */
  clamp: Record<Method, LadderMark[]>;
  /** Hours out of order. */
  bad: Set<number>;
  cover: Record<Method, Coverage>;
  reported: number | null;
  /** Added after the first run: hours when no open strike had a usable quote, so every chance came from the silent-strike rules. */
  silent: Set<number>;
  /** Added after the first run: trading hours with a value where some open strike counted as 0 only because it had never been quoted. */
  neverQuoted: number;
}

/** The other jobs ladder, for one month that KXPAYROLLS also lists. */
interface Other {
  ticker: string;
  end: number;
  strikes: number;
  match: Studied;
  outcomes: Outcome[];
  silent: Set<number>;
}

/** Hours (of `marks`) when every open strike counts only by the silent-strike rules: 0 (rule 4) or 1 (its mirror at 95¢). */
function silentHours(outcomes: Outcome[], marks: number[]): Set<number> {
  return new Set(
    marks.filter((t) => {
      const open = openRungs(outcomes, t);
      return open.length > 0 && open.every((o) => ["4_zero", "4_one"].includes(String(nearCertain(o, t, o.at(t)).rule)));
    }),
  );
}

/** Trading hours with a value where some open strike counts as 0 only because it has never been quoted. */
const neverQuotedHours = (outcomes: Outcome[], marks: LadderMark[]) =>
  marks.filter((m) => m.value !== null && isTradingHour(m.t) && openRungs(outcomes, m.t).some((o) => o.lastUsableAt(m.t) === null && nearCertain(o, m.t, o.at(m.t)).rule === "4_zero")).length;

/** The same marks without a value in the silent hours. */
const muted = (marks: LadderMark[], silent: Set<number>): LadderMark[] => marks.map((m) => (silent.has(m.t) && m.value !== null ? { ...m, value: null, p: null } : m));

/** An event with its silent hours left without a value (the check added after the first run). */
function withoutSilent(s: Studied): Studied {
  const by = Object.fromEntries(METHOD_NAMES.map((n) => [n, muted(s.by[n], s.silent)])) as Record<Method, LadderMark[]>;
  const clamp = Object.fromEntries(METHOD_NAMES.map((n) => [n, muted(s.clamp[n], s.silent)])) as Record<Method, LadderMark[]>;
  const cover = Object.fromEntries(METHOD_NAMES.map((n) => [n, payrollsCoverage(by[n], s.opened, s.end)])) as Record<Method, Coverage>;
  return { ...s, by, clamp, cover };
}

async function main() {
  const events = await list("KXPAYROLLS");
  const sorted = [...events].map(([ticker, markets]) => ({ ticker, markets, end: endOf(ticker, markets) })).sort((a, b) => a.end - b.end);

  // Section 4: every event's close against the guard's end.
  console.log("\n## Release time (section 4)\n\n| Event | Strikes | Kalshi closed (ET) | Closes | Settled (ET) | Expected value ends (ET) | Moved |\n| --- | --- | --- | --- | --- | --- | --- |");
  let moved = 0;
  for (const { ticker, markets, end } of sorted) {
    const closes = new Set(markets.map((m) => m.closeTime));
    const close = Math.min(...markets.map((m) => m.closeTime ?? Infinity));
    const settled = Math.max(...markets.map((m) => m.settlementTs ?? -Infinity));
    if (end !== close) moved++;
    console.log(`| ${ticker} | ${markets.length} | ${et(close)} | ${closes.size} | ${Number.isFinite(settled) ? etDate(settled) : "—"} | ${et(end)} | ${end !== close ? "**yes**" : "no"} |`);
  }
  console.log(`\nEvents: ${sorted.length}; ends moved by the guard: ${moved}`);

  // Sections 2–3: every finished event's hours, under each method.
  const studied: Studied[] = [];
  const leftOut: string[] = [];
  for (const { ticker, markets, end } of sorted) {
    if (end > Date.now()) continue;
    const mapping = mapPayrolls(markets.map((m) => m.raw as PayrollsContract));
    const why =
      mapping.outcomes.length === 0
        ? `strikes unreadable (${[...new Set(mapping.unmapped.map((u) => u.reason))].join(", ")})`
        : markets.length < PAYROLLS_RULES.minStrikes
          ? `${markets.length} strikes`
          : PAYROLLS_SHUTDOWN.has(ticker)
            ? "shutdown month"
            : null;
    if (why) {
      leftOut.push(`| ${ticker} | ${markets.length} | ${why} |`);
      continue;
    }
    const outcomes = await outcomesOf(ticker, markets, mapping.outcomes);
    const opened = Math.min(...markets.map((m) => m.openTime ?? Infinity));
    const marks = hourlyMarks(Math.max(opened, end - PAYROLLS_RULES.coverageDays * DAY_MS), end - 1);
    const by = Object.fromEntries(METHOD_NAMES.map((name) => [name, ladderAt(outcomes, marks, PAYROLLS_TICK, METHODS[name], repeatEndGaps)])) as Record<Method, LadderMark[]>;
    const clamp = Object.fromEntries(METHOD_NAMES.map((name) => [name, ladderAt(outcomes, marks, PAYROLLS_TICK, METHODS[name])])) as Record<Method, LadderMark[]>;
    const bad = new Set(by.drop.filter((m) => m.missing === "out_of_order").map((m) => m.t));
    const cover = Object.fromEntries(METHOD_NAMES.map((name) => [name, payrollsCoverage(by[name], opened, end)])) as Record<Method, Coverage>;
    const reported = reportedThousands((markets[0].raw as PayrollsContract).expiration_value);
    const silent = silentHours(outcomes, marks);
    // Added with the app's rule (2026-12-09): the app's no-quote rule must give exactly the values of the muted marks below.
    for (const name of METHOD_NAMES) {
      const app = ladderAt(outcomes, marks, PAYROLLS_TICK, METHODS[name], repeatEndGaps, true);
      const mutedValues = muted(by[name], silent);
      const differ = app.findIndex((m, i) => m.value !== mutedValues[i].value);
      if (differ >= 0) throw new Error(`${ticker} (${name}): the app's no-quote rule differs from the script's at ${new Date(app[differ].t).toISOString()}`);
    }
    studied.push({ ticker, strikes: markets.length, opened, end, marks, by, clamp, bad, cover, reported, silent, neverQuoted: neverQuotedHours(outcomes, by.drop) });
    console.error(`${ticker}: ${api.requests} requests so far`);
  }

  // Section 6's other ladder, read once for both analyses.
  const others: Other[] = [];
  for (const [ticker, markets] of await list("KXUSNFP")) {
    const end = endOf(ticker, markets);
    const match = studied.find((s) => etDate(s.end) === etDate(end));
    if (!match) {
      console.log(`\nKXUSNFP: ${ticker} matches no event studied`);
      continue;
    }
    const strikes = markets.map((m) => {
      const label = /^Above (-?\d+)K$/.exec(m.raw.yes_sub_title ?? "");
      const floor = (m.raw as PayrollsContract).floor_strike;
      if (!label || floor === undefined || floor === null || Number(label[1]) * 1000 !== floor) throw new Error(`${m.ticker}: unreadable strike`);
      return { ticker: m.ticker, value: Math.floor(floor / 1000) };
    });
    const outcomes = await outcomesOf(ticker, markets, strikes);
    others.push({ ticker, end, strikes: markets.length, match, outcomes, silent: silentHours(outcomes, match.marks) });
  }
  others.sort((a, b) => a.end - b.end);

  console.log("\n## Left out before any history is read (section 3)\n\n| Event | Strikes | Why |\n| --- | --- | --- |");
  console.log(leftOut.join("\n"));

  analyse("# As the rules are written", studied, others, false);

  // Added after the first run (2026-12-07): hours when no strike had a usable quote.
  console.log("\n# Found after the first run: hours without any quote\n\n| Event | Trading hours | With a value under drop | Of those, no strike quoted | Some strike never quoted |\n| --- | --- | --- | --- | --- |");
  for (const s of studied) {
    const valid = s.by.drop.filter((m) => m.value !== null && isTradingHour(m.t));
    const silent = valid.filter((m) => s.silent.has(m.t)).length;
    if (silent > 0 || s.neverQuoted > 0) console.log(`| ${s.ticker} | ${s.cover.drop.hours} | ${valid.length} | ${silent} | ${s.neverQuoted} |`);
  }
  const silentTotal = studied.reduce((a, s) => a + s.by.drop.filter((m) => m.value !== null && isTradingHour(m.t) && s.silent.has(m.t)).length, 0);
  console.log(`\nAll: ${silentTotal} trading hours with a value had no strike quoted, of ${studied.reduce((a, s) => a + s.cover.drop.valid, 0)} with a value; events with any: ${studied.filter((s) => s.by.drop.some((m) => m.value !== null && isTradingHour(m.t) && s.silent.has(m.t))).length}`);
  for (const o of others) console.log(`${o.ticker}: ${[...o.silent].filter(isTradingHour).length} trading hours with no strike quoted`);

  analyse("# With those hours left without a value (the rule adopted on 2026-12-07)", studied.map(withoutSilent), others, true);
  console.log(`\n${api.requests} Kalshi requests`);
}

/** Sections 2, 3, 5 and 6 on the events read: the choices, then everything measured under them. */
function analyse(title: string, studied: Studied[], others: Other[], withoutSilentHours: boolean) {
  console.log(`\n${title}\n\n## Coverage (share of trading hours with an expected value)\n\n| Event | Strikes | Trading hours | Out of order | Too few strikes | Drop | Plain repair | Weighted repair |\n| --- | --- | --- | --- | --- | --- | --- | --- |`);
  const sum = (f: (s: Studied) => number) => studied.reduce((a, s) => a + f(s), 0);
  for (const s of studied) {
    const tooFew = s.by.drop.filter((m) => m.missing === "too_few_strikes" && isTradingHour(m.t)).length;
    const badHours = s.by.drop.filter((m) => m.missing === "out_of_order" && isTradingHour(m.t)).length;
    console.log(`| ${s.ticker} | ${s.strikes} | ${s.cover.drop.hours} | ${badHours} | ${tooFew} | ${METHOD_NAMES.map((n) => pct(s.cover[n].valid, s.cover[n].hours)).join(" | ")} |`);
  }
  const hours = sum((s) => s.cover.drop.hours);
  console.log(`| **All** | | ${hours} | | | ${METHOD_NAMES.map((n) => pct(sum((s) => s.cover[n].valid), hours)).join(" | ")} |`);
  console.log(`\nEvents with enough coverage: ${METHOD_NAMES.map((n) => `${n} ${studied.filter((s) => enoughPayrollsCoverage(s.cover[n])).length}`).join(", ")} (of ${studied.length})`);
  // Section 5: jump sizes, on the drop series of events with enough coverage under drop.
  const sizing = studied.filter((s) => enoughPayrollsCoverage(s.cover.drop));
  const hourlyDrop = sizing.map((s) => hourlyChanges(s.by.drop, s.bad));
  console.log(`\n## Jump sizes (section 5), on the drop series of ${sizing.length} events\n\n| Hourly size | Jumps | Hourly changes | Share | Median per event |\n| --- | --- | --- | --- | --- |`);
  const hourlyN = hourlyDrop.reduce((a, cs) => a + cs.length, 0);
  const hourlyJumps = (size: number) => hourlyDrop.reduce((a, cs) => a + jumpsOf(cs, size), 0);
  for (const size of JUMP_RULES.hourly) {
    console.log(`| ${size} | ${hourlyJumps(size)} | ${hourlyN} | ${((100 * hourlyJumps(size)) / hourlyN).toFixed(1)}% | ${median(hourlyDrop.map((cs) => jumpsOf(cs, size)))} |`);
  }
  // The smallest size whose jumps are at most 5% of hourly changes; the largest if none is.
  const hourlySize = JUMP_RULES.hourly.find((size) => hourlyJumps(size) <= JUMP_RULES.maxHourlyShare * hourlyN + EPS) ?? JUMP_RULES.hourly[JUMP_RULES.hourly.length - 1];
  console.log(`\n| Daily size | Events with ≥ ${JUMP_RULES.minQuietDays} quiet days | Share | Median quiet days | Median daily jumps | Daily rows (median) |\n| --- | --- | --- | --- | --- | --- |`);
  const quietPass = (size: number) => sizing.filter((s) => quietDays(s.by.drop, s.bad, size) >= JUMP_RULES.minQuietDays).length;
  for (const size of JUMP_RULES.daily) {
    const passing = quietPass(size);
    console.log(
      `| ${size} | ${passing} of ${sizing.length} | ${pct(passing, sizing.length)} | ${median(sizing.map((s) => quietDays(s.by.drop, s.bad, size)))} | ${median(sizing.map((s) => jumpsOf(dailyChanges(s.by.drop, s.bad), size)))} | ${median(sizing.map((s) => dailyRows(s.by.drop).length))} |`,
    );
  }
  const dailySize = JUMP_RULES.daily.find((size) => quietPass(size) >= JUMP_RULES.minQuietShare * sizing.length - EPS) ?? JUMP_RULES.daily[JUMP_RULES.daily.length - 1];
  console.log(`\n=> hourly ${hourlySize} thousand, daily ${dailySize} thousand`);

  // Section 2: drop or repair, with those sizes, over every event studied.
  const rate = (cs: Change[], size: number) => ({ jumps: jumpsOf(cs, size), n: cs.length });
  const normalHourly = rate(studied.flatMap((s) => hourlyChanges(s.by.drop, s.bad)), hourlySize);
  const normalDaily = rate(studied.flatMap((s) => dailyChanges(s.by.drop, s.bad)), dailySize);
  const ratio = (a: { jumps: number; n: number }, b: { jumps: number; n: number }) => a.jumps / a.n / (b.jumps / b.n);
  console.log(`\n## Drop or repair (section 2)\n\nNormal hours: ${normalHourly.jumps} hourly jumps in ${normalHourly.n} changes; ${normalDaily.jumps} daily jumps in ${normalDaily.n}.\n`);
  console.log("| Repair | Hourly changes touching a repaired hour | Hourly jumps there | Hourly ratio | Daily changes with a repaired end | Daily jumps there | Daily ratio | Bar 1 | Bar 2 | Bar 3 | Qualifies |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  const qualifying: { name: Method; hourlyRatio: number }[] = [];
  for (const name of ["plain", "weighted"] as const) {
    const h = rate(studied.flatMap((s) => hourlyChanges(s.by[name], s.bad).filter((c) => c.repaired)), hourlySize);
    const d = rate(studied.flatMap((s) => dailyChanges(s.by[name], s.bad).filter((c) => c.repaired)), dailySize);
    const bar1 = h.n >= REPAIR_BARS.minRepairedChanges;
    const bar2 = h.jumps / h.n <= (REPAIR_BARS.maxJumpRatio * normalHourly.jumps) / normalHourly.n + EPS;
    const bar3 = d.n >= REPAIR_BARS.minRepairedDays && d.jumps / d.n <= (REPAIR_BARS.maxJumpRatio * normalDaily.jumps) / normalDaily.n + EPS;
    const yes = bar1 && bar2 && bar3;
    if (yes) qualifying.push({ name, hourlyRatio: ratio(h, normalHourly) });
    console.log(`| ${name} | ${h.n} | ${h.jumps} | ${k(ratio(h, normalHourly), 2)}× | ${d.n} | ${d.jumps} | ${k(ratio(d, normalDaily), 2)}× | ${bar1 ? "met" : "missed"} | ${bar2 ? "met" : "missed"} | ${bar3 ? "met" : "missed"} | ${yes ? "yes" : "no"} |`);
  }
  // Neither: drop. One: it. Both: the lower hourly ratio, and plain on a tie.
  const chosen: Method = qualifying.length === 0 ? "drop" : qualifying.reduce((a, b) => (b.hourlyRatio < a.hourlyRatio - EPS ? b : a)).name;
  console.log(`\n=> ${chosen}`);

  // The events studied, under the choice.
  const included = studied.filter((s) => enoughPayrollsCoverage(s.cover[chosen]));
  console.log(`\n## Each event, under ${chosen} (hourly jumps ≥ ${hourlySize}, daily ≥ ${dailySize})\n\n| Event | Strikes | Trading hours | Coverage | Hourly jumps | Daily jumps | Quiet days | Reported | Included |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |`);
  for (const s of studied) {
    const hc = hourlyChanges(s.by[chosen], s.bad);
    const dc = dailyChanges(s.by[chosen], s.bad);
    console.log(
      `| ${s.ticker} | ${s.strikes} | ${s.cover[chosen].hours} | ${pct(s.cover[chosen].valid, s.cover[chosen].hours)} | ${jumpsOf(hc, hourlySize)} of ${hc.length} | ${jumpsOf(dc, dailySize)} of ${dc.length} | ${quietDays(s.by[chosen], s.bad, dailySize)} | ${s.reported ?? "—"} | ${enoughPayrollsCoverage(s.cover[chosen]) ? "yes" : "**no**"} |`,
    );
  }
  const allHourly = included.flatMap((s) => hourlyChanges(s.by[chosen], s.bad));
  const allDaily = included.flatMap((s) => dailyChanges(s.by[chosen], s.bad));
  console.log(`\nIncluded: ${included.length} of ${studied.length}. Hourly jumps ${jumpsOf(allHourly, hourlySize)} in ${allHourly.length} changes; daily jumps ${jumpsOf(allDaily, dailySize)} in ${allDaily.length}.`);
  console.log(`Left out for coverage: ${studied.filter((s) => !included.includes(s)).map((s) => s.ticker).join(", ") || "none"}`);

  // Section 6: the ends, repeated against CPI's rule (the user's sensitivity check).
  console.log(`\n## The ends: repeated gap against CPI's rule (section 6), under ${chosen}\n\n| Event | Hours compared | Median abs. difference | Largest | Hours with a value only under CPI's rule |\n| --- | --- | --- | --- | --- |`);
  const medians: number[] = [];
  for (const s of included) {
    const diffs: number[] = [];
    let onlyClamp = 0;
    s.by[chosen].forEach((m, i) => {
      const c = s.clamp[chosen][i];
      if (!isTradingHour(m.t)) return;
      if (m.value !== null && c.value !== null) diffs.push(Math.abs(m.value - c.value));
      else if (c.value !== null) onlyClamp++;
    });
    medians.push(median(diffs));
    console.log(`| ${s.ticker} | ${diffs.length} | ${k(median(diffs), 2)} | ${k(Math.max(...diffs), 2)} | ${onlyClamp} |`);
  }
  console.log(`\nEvents whose median difference reaches the hourly size (${hourlySize}): ${medians.filter((x) => x >= hourlySize - EPS).length} of ${included.length}; the daily size (${dailySize}): ${medians.filter((x) => x >= dailySize - EPS).length}`);
  for (const [label, pick] of [["Repeated gap", (s: Studied) => s.by[chosen]], ["CPI's rule", (s: Studied) => s.clamp[chosen]]] as const) {
    const hc = included.flatMap((s) => hourlyChanges(pick(s), s.bad));
    const dc = included.flatMap((s) => dailyChanges(pick(s), s.bad));
    const errors = included.flatMap((s) => {
      const last = pick(s)[pick(s).length - 1].value;
      return s.reported === null || last === null ? [] : [last - s.reported];
    });
    console.log(
      `${label}: hourly jumps ${jumpsOf(hc, hourlySize)} of ${hc.length}; daily jumps ${jumpsOf(dc, dailySize)} of ${dc.length}; last hour minus reported over ${errors.length} events: mean ${k(mean(errors))}, median ${k(median(errors))}, mean absolute ${k(mean(errors.map(Math.abs)))}`,
    );
  }

  // Section 6: KXUSNFP, the other jobs ladder, on the months both list.
  console.log(`\n## KXUSNFP (section 6), under ${chosen}\n\n| KXUSNFP event | KXPAYROLLS event | Strikes | Hours with both | Median level gap |\n| --- | --- | --- | --- | --- |`);
  const paired = { hourly: [] as ReturnType<typeof pairedChanges>, daily: [] as ReturnType<typeof pairedChanges> };
  const levels: number[] = [];
  for (const o of others) {
    const match = studied.find((s) => s.ticker === o.match.ticker)!;
    const raw = ladderAt(o.outcomes, match.marks, PAYROLLS_TICK, METHODS[chosen], repeatEndGaps);
    const marks = withoutSilentHours ? muted(raw, o.silent) : raw;
    const gaps = match.by[chosen].flatMap((m, i) => (isTradingHour(m.t) && m.value !== null && marks[i].value !== null ? [Math.abs(m.value - marks[i].value!)] : []));
    levels.push(...gaps);
    paired.hourly.push(...pairedChanges(match.by[chosen], marks, false));
    paired.daily.push(...pairedChanges(match.by[chosen], marks, true));
    console.log(`| ${o.ticker} (ends ${et(o.end)}) | ${match.ticker} | ${o.strikes} | ${gaps.length} | ${k(median(gaps))} |`);
  }
  console.log(`\nAll: median level gap ${k(median(levels))} over ${levels.length} hours\n\n| Spans | n | Level gap | Change gap | Same direction | Opposite | No change |\n| --- | --- | --- | --- | --- | --- | --- |`);
  for (const [name, all, size] of [["Hourly", paired.hourly, hourlySize], ["Daily", paired.daily, dailySize]] as const) {
    for (const [label, xs] of [["all", all], [`jumps of ${size} or more`, all.filter((c) => Math.abs(c.ladder) >= size - EPS)]] as const) {
      const same = xs.filter((c) => c.ladder * c.other > 0).length;
      const opposite = xs.filter((c) => c.ladder * c.other < 0).length;
      console.log(`| ${name}, ${label} | ${xs.length} | ${k(median(xs.map((c) => c.level)), 2)} | ${k(median(xs.map((c) => Math.abs(c.ladder - c.other))), 2)} | ${same} | ${opposite} | ${xs.length - same - opposite} |`);
    }
  }
}

void (process.argv.includes("--example") ? example() : main()).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
