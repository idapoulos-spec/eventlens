// A Fed decision event for the read path's tests: its outcome markets as Kalshi words them, and a
// fake Kalshi that serves the event, its candles (live, batched, or archived), and its archive list.

import { vi } from "vitest";
import type { RawMarket } from "@/lib/kalshi/types";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** suffix, custom_strike, YES label, and a closing book (bid, ask) the fake candles hold. */
export const OUTCOMES: [string, Record<string, string>, string, number, number][] = [
  ["C26", { Cut: ">25" }, "Cut >25bps", 0, 0.01],
  ["C25", { Cut: "25" }, "Cut 25bps", 0.09, 0.11],
  ["H0", { Hike: "0" }, "Fed maintains rate", 0.79, 0.81],
  ["H25", { Hike: "25" }, "Hike 25bps", 0.04, 0.06],
  ["H26", { Hike: ">25" }, "Hike >25bps", 0, 0.01],
];

export function fedMarkets(event: string, { status, open, close }: { status: string; open: number; close: number }): RawMarket[] {
  return OUTCOMES.map(([suffix, strike, label, bid, ask]) => {
    const [word, amount] = Object.entries(strike)[0];
    return {
      ticker: `${event}-${suffix}`,
      event_ticker: event,
      status,
      yes_sub_title: label,
      title: `Will the Federal Reserve ${word} rates by ${amount}bps?`,
      rules_primary: `If the Federal Reserve does a ${word} of ${amount}bps, then the market resolves to Yes.`,
      custom_strike: strike,
      open_time: new Date(open).toISOString(),
      close_time: new Date(close).toISOString(),
      yes_bid_dollars: bid.toFixed(4),
      yes_ask_dollars: ask.toFixed(4),
      result: status === "finalized" ? (suffix === "H0" ? "yes" : "no") : "",
    } as RawMarket;
  });
}

/** The book of an outcome's fake candles, by ticker suffix. */
export const bookOf = (ticker: string) => OUTCOMES.find(([suffix]) => ticker.endsWith(`-${suffix}`))!;

export interface FakeEvent {
  ticker: string;
  /** The live event's markets: empty once archived. */
  live: RawMarket[];
  /** The archive's markets for the event. */
  archive?: RawMarket[];
  /** Candle end times every outcome has a candle at (its fixed book). */
  candleTimes: number[];
  /** Another event's closing books (bid, ask) by ticker and time; the Fed decision's by default. */
  book?: (ticker: string, t: number) => [bid: number, ask: number];
}

/** One request in a readable form: host, path, and the parameters that tell requests apart. */
export function describeRequest(url: URL): string {
  const keep = ["symbol", "interval", "outputsize", "start_date", "end_date", "period_interval", "start_ts", "end_ts", "market_tickers", "event_ticker"];
  const q = [...url.searchParams].filter(([k]) => keep.includes(k)).map(([k, v]) => `${k}=${v}`);
  const host = url.hostname.includes("kalshi") ? "kalshi" : "twelvedata";
  return `${host} ${url.pathname.replace("/trade-api/v2", "")}${q.length ? ` ${q.join(" ")}` : ""}`;
}

/** Stubs fetch for Kalshi (this event only) and Twelve Data; returns every request, described. */
export function stubUpstreams(fake: FakeEvent): string[] {
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = new URL(String(input));
    requests.push(describeRequest(url));
    const path = url.pathname.replace("/trade-api/v2", "");
    const q = url.searchParams;
    const inRange = (t: number) => t / 1000 >= Number(q.get("start_ts")) && t / 1000 <= Number(q.get("end_ts"));
    const candles = (ticker: string, live: boolean) => {
      return fake.candleTimes.filter(inRange).map((t) => {
        const [bid, ask] = fake.book?.(ticker, t) ?? (bookOf(ticker).slice(3) as [number, number]);
        return {
          end_period_ts: t / 1000,
          yes_bid: live ? { close_dollars: bid.toFixed(4) } : { close: bid.toFixed(4) },
          yes_ask: live ? { close_dollars: ask.toFixed(4) } : { close: ask.toFixed(4) },
          price: {},
        };
      });
    };

    if (path === `/events/${fake.ticker}`) {
      return Response.json({ event: { event_ticker: fake.ticker, series_ticker: "KXFEDDECISION", title: "Fed decision", mutually_exclusive: true, markets: fake.live }, markets: [] });
    }
    if (path === "/historical/markets" && q.get("event_ticker") === fake.ticker) return Response.json({ markets: fake.archive ?? [], cursor: "" });
    if (path === "/markets/candlesticks") {
      const tickers = (q.get("market_tickers") ?? "").split(",");
      return Response.json({ markets: tickers.map((t) => ({ market_ticker: t, candlesticks: candles(t, true) })) });
    }
    const archived = /^\/historical\/markets\/([^/]+)\/candlesticks$/.exec(path);
    if (archived) return Response.json({ candlesticks: candles(archived[1], false) });
    if (path === "/quote") return Response.json({ symbol: "TLT", close: "90", datetime: "2026-10-07", is_market_open: true });
    if (path === "/time_series") {
      const daily = q.get("interval") === "1day";
      return Response.json({
        status: "ok",
        meta: { exchange_timezone: "America/New_York" },
        values: [{ datetime: daily ? "2026-10-06" : "2026-10-07 14:00:00", open: "1", high: "1", low: "1", close: "1" }],
      });
    }
    return Response.json({}, { status: 404 });
  });
  return requests;
}

// ---- A monthly CPI event: a ladder of strikes ----

/** Each strike (%), and the chance of CPI above it, held in every candle. */
export const CPI_STRIKES: [strike: number, p: number][] = [
  [0, 0.98],
  [0.1, 0.9],
  [0.2, 0.7],
  [0.3, 0.3],
  [0.4, 0.08],
  [0.5, 0.02],
];

/** The event's markets as Kalshi words them. `reported` (%) settles each strike. */
export function cpiMarkets(event: string, { status, open, close, reported, strikes = CPI_STRIKES }: { status: string; open: number; close: number; reported?: number; strikes?: [number, number][] }): RawMarket[] {
  return strikes.map(([strike, p]) => ({
    ticker: `${event}-T${strike.toFixed(1)}`,
    event_ticker: event,
    status,
    yes_sub_title: `Above ${strike.toFixed(1)}%`,
    title: `Will CPI rise more than ${strike.toFixed(1)}% in September 2026?`,
    rules_primary: `If the Consumer Price Index (CPI) increases by more than ${strike.toFixed(1)}% in September 2026, then the market resolves to Yes.`,
    strike_type: "greater",
    floor_strike: strike,
    open_time: new Date(open).toISOString(),
    close_time: new Date(close).toISOString(),
    yes_bid_dollars: (p - 0.01).toFixed(4),
    yes_ask_dollars: (p + 0.01).toFixed(4),
    result: reported === undefined ? "" : strike < reported - 1e-9 ? "yes" : "no",
  })) as RawMarket[];
}

/** Each strike's candles: 1¢ either side of its chance. */
export function cpiBook(ticker: string): [number, number] {
  const p = CPI_STRIKES.find(([s]) => ticker.endsWith(`-T${s.toFixed(1)}`))![1];
  return [p - 0.01, p + 0.01];
}

// ---- A monthly jobs event: a ladder of strikes in thousands of jobs ----

/** Each strike (thousands of jobs), and the chance of the number being above it, held in every candle. */
export const PAYROLLS_STRIKES: [strike: number, p: number][] = [
  [-25, 0.95],
  [0, 0.88],
  [25, 0.7],
  [50, 0.5],
  [75, 0.3],
  [100, 0.12],
  [150, 0.05],
];

/** The event's markets as Kalshi words them today. `reported` (thousands) settles each strike and sets Kalshi's expiration value. */
export function payrollsMarkets(
  event: string,
  { status, open, close, reported, expiration = true, strikes = PAYROLLS_STRIKES }: { status: string; open: number; close: number; reported?: number; expiration?: boolean; strikes?: [number, number][] },
): RawMarket[] {
  return strikes.map(([strike, p]) => ({
    ticker: `${event}-T${strike * 1000}`,
    event_ticker: event,
    status,
    yes_sub_title: `Above ${(strike * 1000).toLocaleString("en-US")}`,
    title: `Will above ${strike * 1000} jobs be added in September 2026?`,
    rules_primary: `If the increase in total non-farm payroll employment is above ${strike * 1000} as reported by the Bureau of Labor Statistics Monthly Employment Situation Report for the month of September 2026, then the market resolves to Yes.`,
    strike_type: "greater",
    floor_strike: strike * 1000,
    open_time: new Date(open).toISOString(),
    close_time: new Date(close).toISOString(),
    yes_bid_dollars: (p - 0.01).toFixed(4),
    yes_ask_dollars: (p + 0.01).toFixed(4),
    result: reported === undefined ? "" : strike < reported ? "yes" : "no",
    ...(reported !== undefined && expiration && { expiration_value: (reported * 1000).toLocaleString("en-US") }),
  })) as RawMarket[];
}

/** Each jobs strike's candles: 1¢ either side of its chance. */
export function payrollsBook(ticker: string): [number, number] {
  const p = PAYROLLS_STRIKES.find(([s]) => ticker.endsWith(`-T${s * 1000}`))![1];
  return [p - 0.01, p + 0.01];
}
