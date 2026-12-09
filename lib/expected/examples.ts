import "server-only";

import { LIVE } from "@/lib/fetch-cache";
import { kalshiGet } from "@/lib/kalshi/client";
import type { RawEventsPage, RawMarket } from "@/lib/kalshi/types";
import { isOpenOutcome, pickEventOutcome } from "@/lib/scan/candidates";
import { beforeRelease } from "./releases";
import { CPI_MONTHLY, FED_DECISION, PAYROLLS_MONTHLY, type ExpectedSeries } from "./series";

// The start screen's example buttons: the next open Fed decision, CPI, and jobs events, and the most
// traded open outcome of that Fed meeting, looked up on Kalshi so they never point at a finished
// event. The page doesn't wait for them (they stream in), and they never fail it: each series is
// kept in this server's memory, a failed or slow lookup keeps the last good examples (or none), and
// an example whose close has passed is never shown. Kalshi only; no Twelve Data.

/** One example: a stock, a Kalshi ticker, and what the button says. */
export interface Example {
  stock: string;
  kalshi: string;
  label: string;
}

/** An example and when it stops being one: its market's close, or the event's first. */
interface TimedExample extends Example {
  close: number;
}

/** How long a lookup is used before it's made again, at most (it also ends at an example's close). */
export const EXAMPLES_FRESH_MS = 30 * 60_000;
/** After a failed or slow lookup, how long to wait before asking Kalshi again. */
export const EXAMPLES_RETRY_MS = 2 * 60_000;
/** Kalshi gets this long to answer, so the examples never take long to appear. */
export const EXAMPLES_TIMEOUT_MS = 3_000;

const MONTHS: Record<string, string> = {
  JAN: "January",
  FEB: "February",
  MAR: "March",
  APR: "April",
  MAY: "May",
  JUN: "June",
  JUL: "July",
  AUG: "August",
  SEP: "September",
  OCT: "October",
  NOV: "November",
  DEC: "December",
};

/** The month an event ticker names ("KXCPI-26NOV" → "November"), or null. */
export function tickerMonth(ticker: string): string | null {
  const m = /-\d{2}([A-Z]{3})/.exec(ticker);
  return (m && MONTHS[m[1]]) ?? null;
}

interface Source {
  series: ExpectedSeries;
  stock: string;
  label: (month: string | null) => string;
  /** Also an example of one market: the event's most traded open outcome. */
  market?: { stock: string; label: (month: string | null, outcome: string) => string };
}

/** The stocks are the ones each series' rules pair it with (docs/prereg). */
const SOURCES: Source[] = [
  {
    series: FED_DECISION,
    stock: "TLT",
    label: (month) => (month ? `Expected Fed move in ${month} (all outcomes)` : "Expected move at the next Fed meeting (all outcomes)"),
    market: {
      stock: "JPM",
      label: (month, outcome) => (month ? `“${outcome}” at the ${month} Fed meeting` : `“${outcome}” at the next Fed meeting`),
    },
  },
  { series: CPI_MONTHLY, stock: "QQQ", label: (month) => (month ? `Expected ${month} CPI change` : "Expected change in the next CPI report") },
  { series: PAYROLLS_MONTHLY, stock: "KRE", label: (month) => (month ? `Expected ${month} jobs number` : "Expected number in the next jobs report") },
];

const closeOf = (m: RawMarket) => {
  const t = m.close_time ? Date.parse(m.close_time) : NaN;
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
};

/**
 * A series' examples from its open events as Kalshi lists them: the open event whose open outcomes
 * close soonest (a CPI or jobs market counts as closed from its release on), and for the Fed, that
 * meeting's most traded open outcome too. Pure.
 */
function pickExamples(source: Source, page: RawEventsPage, now: number): TimedExample[] {
  const events = (page.events ?? []).flatMap((e) => {
    if (!source.series.events.test(e.event_ticker)) return [];
    const markets = source.series.ladder ? beforeRelease(e.markets ?? []) : (e.markets ?? []);
    const open = markets.filter((m) => isOpenOutcome(m, now));
    return open.length > 0 ? [{ ticker: e.event_ticker, open, close: Math.min(...open.map(closeOf)) }] : [];
  });
  events.sort((a, b) => a.close - b.close || (a.ticker < b.ticker ? -1 : 1));
  const next = events[0];
  if (!next) return [];
  const month = tickerMonth(next.ticker);
  const examples: TimedExample[] = [{ stock: source.stock, kalshi: next.ticker, label: source.label(month), close: next.close }];
  if (source.market) {
    const { market } = pickEventOutcome(next.open, now);
    if (market.yes_sub_title) {
      examples.push({ stock: source.market.stock, kalshi: market.ticker, label: source.market.label(month, market.yes_sub_title), close: closeOf(market) });
    }
  }
  return examples;
}

interface Cached {
  examples: TimedExample[];
  /** Until when the lookup is used as is. */
  freshUntil: number;
  /** After a failure, no new lookup before this. */
  retryAt: number;
  pending: Promise<void> | null;
}

const cache = new Map<string, Cached>();

/** Forgets every lookup: for tests. */
export function resetExamples() {
  cache.clear();
}

async function lookUp(source: Source, entry: Cached): Promise<void> {
  const query = new URLSearchParams({ series_ticker: source.series.series, status: "open", with_nested_markets: "true", limit: "200" });
  try {
    const page = await kalshiGet<RawEventsPage>(`/events?${query}`, LIVE, EXAMPLES_TIMEOUT_MS);
    const now = Date.now();
    entry.examples = pickExamples(source, page, now);
    entry.freshUntil = Math.min(now + EXAMPLES_FRESH_MS, ...entry.examples.map((e) => e.close));
    entry.retryAt = 0;
  } catch {
    // Keep the last good examples; ask again after a pause.
    entry.retryAt = Date.now() + EXAMPLES_RETRY_MS;
  }
}

async function seriesExamples(source: Source): Promise<TimedExample[]> {
  let entry = cache.get(source.series.series);
  if (!entry) {
    entry = { examples: [], freshUntil: 0, retryAt: 0, pending: null };
    cache.set(source.series.series, entry);
  }
  const now = Date.now();
  if (now < entry.freshUntil || now < entry.retryAt) return entry.examples;
  const current = entry;
  current.pending ??= lookUp(source, current).finally(() => {
    current.pending = null;
  });
  await current.pending;
  return current.examples;
}

/**
 * The start screen's examples, in order: the Fed event, that meeting's outcome, CPI, and jobs. Never
 * rejects: a series Kalshi can't list right now gives its last good examples, or none.
 */
export async function nextExamples(): Promise<Example[]> {
  try {
    const lists = await Promise.all(SOURCES.map(seriesExamples));
    const now = Date.now();
    return lists.flat().flatMap(({ close, ...example }) => (close > now ? [example] : []));
  } catch {
    return [];
  }
}
