// For tests only: serves the demo's made-up world (world.ts) as Kalshi and Twelve Data answer, so
// the app's real loaders can read it, as lib/history/test-world.ts serves the tests' world. Any
// other request fails the test. Nothing in the app imports this.

import { vi } from "vitest";
import type { RawMarket } from "@/lib/kalshi/types";
import { dailyBars, DEMO_NOW, DEMO_SYMBOLS, midAt, type Bar, type DemoMarket, type DemoWorld } from "./world";

/** The scan's prices always ask for the real default benchmark; in this world it's the pretend market. */
export const BENCHMARK_ALIAS: Record<string, string> = { SPY: "DEMO-MKT" };

const iso = (ms: number) => new Date(ms).toISOString();
const dollars = (cents: number) => (cents / 100).toFixed(4);
const datetime = (ms: number) => iso(ms).slice(0, 19).replace("T", " ");

/** A market as Kalshi lists it, its book as of `now`. */
function rawMarket(m: DemoMarket, now: number): RawMarket {
  const mid = midAt(m.quotes, now);
  return {
    ticker: m.ticker,
    event_ticker: m.event,
    status: "active",
    title: m.title,
    subtitle: m.label,
    yes_sub_title: m.label,
    open_time: iso(m.open),
    close_time: iso(m.close),
    yes_bid_dollars: dollars(mid - 1),
    yes_ask_dollars: dollars(mid + 1),
    last_price_dollars: dollars(mid),
    volume_24h_fp: "1250.00",
    open_interest_fp: "8400.00",
    rules_primary: m.rules,
    result: "",
    ...(m.strike && { custom_strike: m.strike }),
  } as RawMarket;
}

/** Twelve Data's error body for a symbol it doesn't have. */
const noSymbol = () => Response.json({ status: "error", code: 404, message: "symbol not found" });

/** Stubs fetch with the demo world; returns every request it served, as "host path". */
export function stubDemoWorld(world: DemoWorld): string[] {
  const requests: string[] = [];
  const markets = [...world.event.markets, ...world.markets];
  const byTicker = new Map(markets.map((m) => [m.ticker, m]));

  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = new URL(String(input));
    const now = Date.now();
    const q = url.searchParams;
    requests.push(`${url.hostname} ${url.pathname}`);

    if (url.hostname === "api.twelvedata.com") {
      const symbol = q.get("symbol") ?? "";
      const all = world.bars.get(BENCHMARK_ALIAS[symbol] ?? symbol);
      if (!all) return noSymbol();
      // Only bars that had opened by now: today's last one is still forming, and so is today's daily bar.
      const bars = all.filter((b) => b.open <= now);
      if (url.pathname === "/quote") return Response.json(quote(symbol, bars, now));
      if (url.pathname === "/time_series") return timeSeries(q, bars);
      return Response.json({}, { status: 404 });
    }

    if (url.hostname !== "api.elections.kalshi.com") throw new Error(`The demo world doesn't serve ${url.hostname}`);
    const path = url.pathname.replace("/trade-api/v2", "");
    const inRange = (t: number) => t / 1000 >= Number(q.get("start_ts")) && t / 1000 <= Number(q.get("end_ts")) && t <= now;
    let match: RegExpExecArray | null;
    if (path === "/markets/trades") return Response.json({ trades: [] });
    if (path === "/markets/candlesticks") {
      const asked = (q.get("market_tickers") ?? "").split(",").map((t) => byTicker.get(t)).filter((m): m is DemoMarket => m !== undefined);
      return Response.json({
        markets: asked.map((m) => ({
          market_ticker: m.ticker,
          candlesticks: m.quotes
            .filter((c) => inRange(c.t))
            .map((c) => ({ end_period_ts: c.t / 1000, yes_bid: { close_dollars: dollars(c.bid) }, yes_ask: { close_dollars: dollars(c.ask) }, price: {} })),
        })),
      });
    }
    // Nothing in this world settled before Kalshi's archive cutoff.
    if (path.startsWith("/historical/")) return Response.json({}, { status: 404 });
    if ((match = /^\/markets\/([^/]+)$/.exec(path))) {
      const m = byTicker.get(decodeURIComponent(match[1]));
      return m ? Response.json({ market: rawMarket(m, now) }) : Response.json({}, { status: 404 });
    }
    if ((match = /^\/events\/([^/]+)$/.exec(path))) {
      const ticker = decodeURIComponent(match[1]);
      const outcomes = markets.filter((m) => m.event === ticker);
      if (outcomes.length === 0) return Response.json({}, { status: 404 });
      const isEvent = ticker === world.event.ticker;
      return Response.json({
        event: {
          event_ticker: ticker,
          series_ticker: ticker.split("-")[0],
          title: isEvent ? world.event.title : outcomes[0].title,
          sub_title: isEvent ? world.event.subtitle : "",
          mutually_exclusive: isEvent,
          markets: outcomes.map((m) => rawMarket(m, now)),
        },
        markets: [],
      });
    }
    return Response.json({}, { status: 404 });
  });
  return requests;
}

/** /quote: the latest bar's close, against the last completed session's. */
function quote(symbol: string, bars: Bar[], now: number) {
  const days = dailyBars(bars);
  const today = days.at(-1)!;
  const previous = days.at(-2)!;
  const last = bars.at(-1)!;
  const recent = days.slice(-31, -1);
  const average = Math.round(recent.reduce((s, d) => s + d.volume, 0) / recent.length);
  const change = last.close - previous.close;
  return {
    symbol,
    name: DEMO_SYMBOLS.find((s) => s.symbol === (BENCHMARK_ALIAS[symbol] ?? symbol))?.name,
    exchange: "DEMO",
    currency: "USD",
    datetime: iso(today.open).slice(0, 10),
    close: last.close.toFixed(2),
    previous_close: previous.close.toFixed(2),
    change: change.toFixed(2),
    percent_change: ((100 * change) / previous.close).toFixed(4),
    volume: String(today.volume),
    average_volume: String(average),
    // The demo's clock stops in the middle of a session.
    is_market_open: now < today.open + 21 * 60 * 60 * 1000,
  };
}

/** /time_series: bars within [start_date, end_date), newest first, at most outputsize. Daily bars are built from the bars that had opened. */
function timeSeries(q: URLSearchParams, bars: Bar[]): Response {
  const daily = q.get("interval") === "1day";
  const from = q.get("start_date") ? Date.parse(`${q.get("start_date")}T00:00:00Z`) : -Infinity;
  const to = q.get("end_date") ? Date.parse(`${q.get("end_date")}T00:00:00Z`) : Infinity;
  const values = (daily ? dailyBars(bars) : bars)
    .filter((b) => b.open >= from && b.open < to)
    .reverse()
    .slice(0, Number(q.get("outputsize")))
    .map((b) => {
      const close = b.close.toFixed(2);
      return { datetime: daily ? datetime(b.open).slice(0, 10) : datetime(b.open), open: close, high: close, low: close, close, volume: String(b.volume) };
    });
  return Response.json({ status: "ok", meta: { exchange_timezone: "America/New_York" }, values });
}

export { DEMO_NOW };
