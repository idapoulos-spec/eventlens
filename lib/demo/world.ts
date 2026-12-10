// The demo's made-up world: a pretend Fed-style rate decision with five outcomes, seven pretend
// single markets, and four pretend funds and companies, all fixed at DEMO_NOW. It's built the way
// lib/history/test-world.ts builds the tests' world (seeded walks, and a Kalshi candle only when a
// quote changes), but on its own, so the golden tests' world stays exactly as it is.
//
// Nothing here is real and nothing here fetches. lib/demo/generate.test.ts serves this world to
// the app's real loaders as Kalshi and Twelve Data answers, once, offline, and keeps what they
// return in lib/demo/data/; the demo pages read only that.

import { mulberry32, type Rng } from "@/lib/analytics/random";
import { timeZoneOffsetMs } from "@/lib/market-data/session";
import { DEMO_ALT_BENCHMARK, DEMO_BENCHMARK, DEMO_NOW, DEMO_SINGLE_MARKETS, WORLD_EVENT } from "./scenarios";

export { DEMO_NOW };

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
const HALF_HOUR_MS = HOUR_MS / 2;

/** Where the pretend stocks' bars start: further back than any window reads. */
const WORLD_START = Date.UTC(2025, 0, 2);

function normal(rng: Rng): number {
  const u = 1 - rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** FNV-1a, so each name has its own stream of random numbers. */
function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** 9:30 New York on every weekday (no holidays) from WORLD_START through DEMO_NOW's day, in UTC ms. */
const SESSION_OPENS: number[] = (() => {
  const opens: number[] = [];
  for (let d = WORLD_START; d <= DEMO_NOW; d += DAY_MS) {
    if ([0, 6].includes(new Date(d).getUTCDay())) continue;
    opens.push(d + 9.5 * HOUR_MS - timeZoneOffsetMs(d + 12 * HOUR_MS, "America/New_York"));
  }
  return opens;
})();

// ---- Kalshi: the pretend event and markets ----

/** A book (cents) from hour `t` on, written only when it changes, as Kalshi writes candles. */
export interface Quote {
  t: number;
  bid: number;
  ask: number;
}

export interface DemoMarket {
  ticker: string;
  event: string;
  title: string;
  /** The YES label. */
  label: string;
  open: number;
  close: number;
  /** For the event's outcomes: Kalshi's strike, e.g. {"Cut": "25"}. */
  strike: Record<string, string> | null;
  rules: string;
  quotes: Quote[];
}

export interface DemoEvent {
  ticker: string;
  title: string;
  subtitle: string;
  markets: DemoMarket[];
}

const EVENT_OPEN = Date.UTC(2026, 2, 2, 15);
/** The pretend meeting's decision: after DEMO_NOW, so the event is still trading. */
const EVENT_CLOSE = Date.UTC(2026, 11, 9, 19);

/** suffix, strike, YES label, starting mid (cents), and the rate change it stands for (bp). */
const OUTCOMES: [string, Record<string, string>, string, number, number][] = [
  ["C26", { Cut: ">25" }, "Cut >25bps", 3, -50],
  ["C25", { Cut: "25" }, "Cut 25bps", 14, -25],
  ["H0", { Hike: "0" }, "No change", 70, 0],
  ["H25", { Hike: "25" }, "Hike 25bps", 10, 25],
  ["H26", { Hike: ">25" }, "Hike >25bps", 3, 50],
];

/** The hour the demo's last Kalshi move lands in: 3 PM New York on DEMO_NOW's day (the hour ending then). */
const LAST_MOVE = Date.UTC(2026, 10, 18, 20);

/**
 * The event's books: in about 15% of hours, 1 or 2 cents move between "no change" and one of the
 * other outcomes (mostly the 25 bp ones), drawn back toward their starting books, with every book
 * kept between 2 and 96 cents. At LAST_MOVE, 4 cents move from "no change" to "hike 25bps", so
 * Kalshi has just moved when the demo's clock stops.
 */
function eventQuotes(): Map<string, Quote[]> {
  const rng = mulberry32(seedOf(`${WORLD_EVENT} demo`));
  const mids = new Map(OUTCOMES.map(([suffix, , , mid]) => [suffix, mid]));
  const quotes = new Map<string, Quote[]>(OUTCOMES.map(([suffix]) => [suffix, []]));
  const write = (t: number, suffix: string) => quotes.get(suffix)!.push({ t, bid: mids.get(suffix)! - 1, ask: mids.get(suffix)! + 1 });
  const shift = (t: number, other: string, cents: number) => {
    mids.set(other, mids.get(other)! + cents);
    mids.set("H0", mids.get("H0")! - cents);
    write(t, other);
    write(t, "H0");
  };
  for (let t = Math.ceil(EVENT_OPEN / HOUR_MS) * HOUR_MS; t <= DEMO_NOW; t += HOUR_MS) {
    if (quotes.get("H0")!.length === 0) {
      for (const [suffix] of OUTCOMES) write(t, suffix);
      continue;
    }
    if (t === LAST_MOVE) {
      shift(t, "H25", 4);
      continue;
    }
    if (rng() >= 0.15) continue;
    // Mostly the 25 bp outcomes, so no handful of big moves carries the whole history.
    const u = rng();
    const other = u < 0.35 ? "C25" : u < 0.7 ? "H25" : u < 0.85 ? "C26" : "H26";
    // Drawn back toward where it started, so "no change" stays the likeliest outcome.
    const start = OUTCOMES.find(([suffix]) => suffix === other)![3];
    const up = 0.5 + Math.max(-0.4, Math.min(0.4, 0.04 * (start - mids.get(other)!)));
    const cents = (rng() < 0.7 ? 1 : 2) * (rng() < up ? 1 : -1);
    const next = mids.get(other)! + cents;
    const hold = mids.get("H0")! - cents;
    if (next < 2 || next > 40 || hold < 2 || hold > 96) continue;
    shift(t, other, cents);
  }
  return quotes;
}

function demoEvent(): DemoEvent {
  const quotes = eventQuotes();
  return {
    ticker: WORLD_EVENT,
    title: "Made-up Fed rate decision",
    subtitle: "A pretend meeting on Dec 9, 2026",
    markets: OUTCOMES.map(([suffix, strike, label]) => {
      const [word, amount] = Object.entries(strike)[0];
      return {
        ticker: `${WORLD_EVENT}-${suffix}`,
        event: WORLD_EVENT,
        title: `Made-up: will the pretend central bank ${word.toLowerCase()} rates by ${amount}bps?`,
        label,
        open: EVENT_OPEN,
        close: EVENT_CLOSE,
        strike,
        rules: `If the pretend central bank does a ${word} of ${amount}bps, then the market resolves to Yes.`,
        quotes: quotes.get(suffix)!,
      };
    }),
  };
}

/** The scan's other candidates: pretend yes/no markets about a pretend town, none linked to any stock. */
const SINGLE_MARKETS: Record<(typeof DEMO_SINGLE_MARKETS)[number], [title: string, label: string]> = {
  "DEMOSNOW-26DEC01-T6": ["Made-up: more than 6 inches of snow in Demoville on Dec 1?", "Above 6 inches"],
  "DEMOFERRY-26DEC-T90": ["Made-up: will the Demoville ferry run on time 90% of December?", "90% or more"],
  "DEMOFAIR-26DEC-T10K": ["Made-up: will the Demoville winter fair sell 10,000 tickets?", "10,000 or more"],
  "DEMOBOOK-26NOV-Y": ["Made-up: will the Demoville library’s top book change this week?", "Yes"],
  "DEMOPARK-26DEC-Y": ["Made-up: will the new Demoville park open by Dec 15?", "Yes"],
  "DEMOVOTE-26DEC-Y": ["Made-up: will the Demoville council pass the bike-lane plan?", "Yes"],
  "DEMOFARE-26DEC-T5": ["Made-up: will the Demoville bus fare rise above $5?", "Above $5"],
};

/** A market's book moves a cent or two in about 8% of hours, a few cents now and then. */
function marketQuotes(ticker: string, open: number, close: number): Quote[] {
  const rng = mulberry32(seedOf(`${ticker} demo`));
  let mid = 30 + Math.floor(rng() * 40);
  let last = 0;
  const quotes: Quote[] = [];
  for (let t = Math.ceil(open / HOUR_MS) * HOUR_MS; t <= Math.min(close, DEMO_NOW); t += HOUR_MS) {
    const u = rng();
    const step = u < 0.06 ? (rng() < 0.65 && last ? last : rng() < 0.5 ? -1 : 1) : u < 0.08 ? Math.round(normal(rng) * 4) : 0;
    last = step === 0 ? 0 : Math.sign(step);
    mid = Math.min(96, Math.max(4, mid + step));
    if (quotes.length === 0 || step !== 0) quotes.push({ t, bid: mid - 1, ask: mid + 1 });
  }
  return quotes;
}

function singleMarkets(): DemoMarket[] {
  return DEMO_SINGLE_MARKETS.map((ticker, i) => {
    const [title, label] = SINGLE_MARKETS[ticker];
    const open = Date.UTC(2026, 5, 1 + 3 * i, 14);
    const close = Date.UTC(2026, 11, 15 + i, 17);
    return {
      ticker,
      event: ticker.split("-").slice(0, 2).join("-"),
      title,
      label,
      open,
      close,
      strike: null,
      rules: `${title.replace(/^Made-up: /, "If ")} Then the market resolves to Yes. (Made up for the EventLens demo.)`,
      quotes: marketQuotes(ticker, open, close),
    };
  });
}

/** The mid (cents) of the last quote at or before `t`; the first quote's before it. */
export function midAt(quotes: Quote[], t: number): number {
  let lo = 0;
  let hi = quotes.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (quotes[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return (quotes[lo].bid + quotes[lo].ask) / 2;
}

/** The event's expected rate change (bp) from its mids at `t`: what the pretend stock is linked to. */
function expectedAt(event: DemoEvent, t: number): number {
  let sum = 0;
  let weighted = 0;
  event.markets.forEach((m, i) => {
    const p = midAt(m.quotes, t);
    sum += p;
    weighted += p * OUTCOMES[i][4];
  });
  return weighted / sum;
}

// ---- Twelve Data: the pretend stocks ----

export interface Bar {
  /** Open time (ms): Twelve Data's datetime. */
  open: number;
  close: number;
  volume: number;
}

export interface DemoSymbol {
  symbol: string;
  name: string;
  exchange: string;
  start: number;
  /** How much it moves with DEMO-MKT, the pretend market. */
  beta: number;
  /** Its own noise: at the open, then each later half hour (log returns' standard deviations). */
  own: [number, number];
  /** Its log price also carries the event's expected value (bp), the same hour and an hour later, times these. */
  link: { sameHour: number; hourLater: number } | null;
  /** Shares traded in a typical half hour. */
  volume: number;
}

/** The pretend market, a pretend tech fund, a stock linked to the event, and one that isn't. */
export const DEMO_SYMBOLS: DemoSymbol[] = [
  { symbol: DEMO_BENCHMARK, name: "Made-up Market Fund", exchange: "DEMO", start: 412.5, beta: 1, own: [0, 0], link: null, volume: 900_000 },
  { symbol: DEMO_ALT_BENCHMARK, name: "Made-up Tech Fund", exchange: "DEMO", start: 186.4, beta: 1.25, own: [0.004, 0.0012], link: null, volume: 300_000 },
  { symbol: "DEMO-A", name: "Made-up Company A", exchange: "DEMO", start: 48.2, beta: 0.9, own: [0.004, 0.001], link: { sameHour: 0.003, hourLater: 0.004 }, volume: 120_000 },
  { symbol: "DEMO-B", name: "Made-up Company B", exchange: "DEMO", start: 112.75, beta: 1.05, own: [0.008, 0.0025], link: null, volume: 80_000 },
];

export interface DemoWorld {
  event: DemoEvent;
  markets: DemoMarket[];
  /** Each symbol's 30-minute bars, oldest first. */
  bars: Map<string, Bar[]>;
}

/** The whole world. Deterministic: the same every time, whatever the date. */
export function demoWorld(): DemoWorld {
  const event = demoEvent();
  const factorRng = mulberry32(seedOf("DEMO-MKT demo"));
  const factor = SESSION_OPENS.map(() => Array.from({ length: 13 }, (_, i) => (i === 0 ? 0.005 : 0.0012) * normal(factorRng)));
  const bars = new Map<string, Bar[]>();
  for (const s of DEMO_SYMBOLS) {
    const rng = mulberry32(seedOf(`${s.symbol} demo`));
    let price = s.start;
    bars.set(
      s.symbol,
      SESSION_OPENS.flatMap((open, d) =>
        factor[d].map((m, i) => {
          price *= Math.exp(s.beta * m + (i === 0 ? s.own[0] : s.own[1]) * normal(rng));
          const end = open + (i + 1) * HALF_HOUR_MS;
          const level = s.link ? Math.exp(s.link.sameHour * expectedAt(event, end) + s.link.hourLater * expectedAt(event, end - HOUR_MS)) : 1;
          const volume = Math.round(s.volume * (i === 0 || i === 12 ? 2 : 1) * (0.6 + 0.8 * rng()));
          return { open: open + i * HALF_HOUR_MS, close: Number((price * level).toFixed(2)), volume };
        }),
      ),
    );
  }
  return { event, markets: singleMarkets(), bars };
}

/** Daily bars (00:00 UTC of the trading date), each closing at its session's last half-hour close. */
export function dailyBars(bars: Bar[]): Bar[] {
  const days: Bar[] = [];
  for (let i = 0; i < bars.length; i += 13) {
    const session = bars.slice(i, i + 13);
    days.push({ open: Math.floor(session[0].open / DAY_MS) * DAY_MS, close: session.at(-1)!.close, volume: session.reduce((s, b) => s + b.volume, 0) });
  }
  return days;
}
