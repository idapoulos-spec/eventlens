import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXAMPLES_FRESH_MS, EXAMPLES_RETRY_MS, nextExamples, resetExamples, tickerMonth } from "./examples";

// server-only throws outside React's server environment; the module only uses it as a marker.
vi.mock("server-only", () => ({}));

// Wednesday, Dec 9, 2026, 3:00 PM New York: an hour after the December Fed meeting's markets closed.
const NOW = Date.UTC(2026, 11, 9, 20, 0);
const MINUTE_MS = 60_000;

const iso = (ms: number) => new Date(ms).toISOString();

interface Market {
  ticker: string;
  label?: string;
  close: number;
  status?: string;
  volume?: number;
}

const event = (ticker: string, markets: Market[]) => ({
  event_ticker: ticker,
  title: ticker,
  markets: markets.map((m) => ({
    ticker: m.ticker,
    event_ticker: ticker,
    yes_sub_title: m.label,
    status: m.status ?? "active",
    close_time: iso(m.close),
    volume_fp: String(m.volume ?? 0),
  })),
});

const FED_JAN = Date.UTC(2027, 0, 27, 18, 59);
const FED_MAR = Date.UTC(2027, 2, 17, 17, 59);
// Kalshi lists CPI and jobs markets closing just before the 8:30 AM New York release.
const CPI_NOV = Date.UTC(2026, 11, 10, 13, 25);
const CPI_DEC = Date.UTC(2027, 0, 13, 13, 25);
const JOBS_DEC = Date.UTC(2027, 0, 8, 13, 25);

/** What Kalshi lists, by series: open events, in no particular order. */
function world(): Record<string, unknown[]> {
  return {
    KXFEDDECISION: [
      event("KXFEDDECISION-27MAR", [
        { ticker: "KXFEDDECISION-27MAR-H0", label: "Fed maintains rate", close: FED_MAR, volume: 900_000 },
        { ticker: "KXFEDDECISION-27MAR-C25", label: "Cut 25bps", close: FED_MAR, volume: 10 },
      ]),
      // Today's meeting: Kalshi still lists it, but its markets have closed.
      event("KXFEDDECISION-26DEC", [{ ticker: "KXFEDDECISION-26DEC-H0", label: "Fed maintains rate", close: Date.UTC(2026, 11, 9, 19), status: "closed", volume: 5_000_000 }]),
      event("KXFEDDECISION-27JAN", [
        { ticker: "KXFEDDECISION-27JAN-H0", label: "Fed maintains rate", close: FED_JAN, volume: 366_740 },
        { ticker: "KXFEDDECISION-27JAN-H25", label: "Hike 25bps", close: FED_JAN, volume: 662_514 },
        // Most traded of all, but no longer open.
        { ticker: "KXFEDDECISION-27JAN-C26", label: "Cut >25bps", close: FED_JAN, status: "closed", volume: 9_000_000 },
      ]),
    ],
    KXCPI: [
      event("KXCPI-26DEC", [{ ticker: "KXCPI-26DEC-T0.3", label: "Above 0.3%", close: CPI_DEC }]),
      event("KXCPI-26NOV", [{ ticker: "KXCPI-26NOV-T0.3", label: "Above 0.3%", close: CPI_NOV }]),
    ],
    KXPAYROLLS: [
      // Another series' ticker in the listing is never an example.
      event("KXPROLLS-26DEC", [{ ticker: "KXPROLLS-26DEC-B50", label: "50k to 75k", close: Date.UTC(2026, 11, 20) }]),
      event("KXPAYROLLS-26DEC", [{ ticker: "KXPAYROLLS-26DEC-T50000", label: "Above 50,000", close: JOBS_DEC }]),
    ],
  };
}

type Answer = Record<string, unknown[]> | "fail" | "timeout";

/** Fakes Kalshi's /events listing and records each request. */
function stubKalshi(answer: () => Answer) {
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = new URL(String(input));
    requests.push(url);
    const a = answer();
    if (a === "timeout") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    if (a === "fail") return new Response("unavailable", { status: 503 });
    return Response.json({ events: a[url.searchParams.get("series_ticker") ?? ""] ?? [], cursor: "" });
  });
  return requests;
}

const at = (ms: number) => vi.setSystemTime(ms);

const NEXT = [
  { stock: "TLT", kalshi: "KXFEDDECISION-27JAN", label: "Expected Fed move in January (all outcomes)" },
  { stock: "JPM", kalshi: "KXFEDDECISION-27JAN-H25", label: "“Hike 25bps” at the January Fed meeting" },
  { stock: "QQQ", kalshi: "KXCPI-26NOV", label: "Expected November CPI change" },
  { stock: "KRE", kalshi: "KXPAYROLLS-26DEC", label: "Expected December jobs number" },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(NOW);
  resetExamples();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the start screen's examples", () => {
  it("are the next open Fed, CPI, and jobs events, and that Fed meeting's most traded open outcome", async () => {
    const requests = stubKalshi(world);
    expect(await nextExamples()).toEqual(NEXT);
    // One listing per series, from Kalshi only: no Twelve Data.
    expect(requests.map((u) => `${u.origin}${u.pathname}`)).toEqual(Array(3).fill("https://api.elections.kalshi.com/trade-api/v2/events"));
    expect(requests.map((u) => u.searchParams.get("series_ticker"))).toEqual(["KXFEDDECISION", "KXCPI", "KXPAYROLLS"]);
    for (const u of requests) expect(Object.fromEntries(u.searchParams)).toMatchObject({ status: "open", with_nested_markets: "true" });
  });

  it("count a CPI or jobs event as closed from its release, even if Kalshi's markets close later", async () => {
    // KXCPI-26NOV's release is 8:30 AM New York on Dec 10 (lib/expected/releases.ts).
    const late = world();
    late.KXCPI = [
      event("KXCPI-26NOV", [{ ticker: "KXCPI-26NOV-T0.3", label: "Above 0.3%", close: Date.UTC(2026, 11, 10, 15) }]),
      event("KXCPI-26DEC", [{ ticker: "KXCPI-26DEC-T0.3", label: "Above 0.3%", close: CPI_DEC }]),
    ];
    stubKalshi(() => late);
    at(Date.UTC(2026, 11, 10, 13, 31));
    expect((await nextExamples()).find((e) => e.stock === "QQQ")).toEqual({ stock: "QQQ", kalshi: "KXCPI-26DEC", label: "Expected December CPI change" });
  });

  it("are kept for 30 minutes, then looked up again", async () => {
    const requests = stubKalshi(world);
    await nextExamples();
    at(NOW + EXAMPLES_FRESH_MS - 1);
    expect(await nextExamples()).toEqual(NEXT);
    expect(requests).toHaveLength(3);
    at(NOW + EXAMPLES_FRESH_MS);
    expect(await nextExamples()).toEqual(NEXT);
    expect(requests).toHaveLength(6);
  });

  it("look a series up again as soon as its example closes, so a button never opens a finished event", async () => {
    const requests = stubKalshi(world);
    at(CPI_NOV - 10 * MINUTE_MS);
    await nextExamples();
    at(CPI_NOV + 1);
    const examples = await nextExamples();
    expect(examples.find((e) => e.stock === "QQQ")).toEqual({ stock: "QQQ", kalshi: "KXCPI-26DEC", label: "Expected December CPI change" });
    // Only CPI's lookup was due: the others are 10 minutes old.
    expect(requests.slice(3).map((u) => u.searchParams.get("series_ticker"))).toEqual(["KXCPI"]);
  });

  it("keep the last good ones when Kalshi fails or is slow, and wait 2 minutes before asking again", async () => {
    let answer: Answer = world();
    const requests = stubKalshi(() => answer);
    await nextExamples();

    for (const failure of ["fail", "timeout"] as const) {
      const start = Date.now() + EXAMPLES_FRESH_MS;
      at(start);
      answer = failure;
      const before = requests.length;
      expect(await nextExamples(), failure).toEqual(NEXT);
      expect(requests.length - before).toBe(3);
      // No new lookup for 2 minutes: the last good examples, at once.
      at(start + EXAMPLES_RETRY_MS - 1);
      expect(await nextExamples(), failure).toEqual(NEXT);
      expect(requests.length - before).toBe(3);
      // Then it asks again.
      at(start + EXAMPLES_RETRY_MS);
      answer = world();
      expect(await nextExamples(), failure).toEqual(NEXT);
      expect(requests.length - before).toBe(6);
    }
  });

  it("drop a kept example once it closes, even while Kalshi can't be reached", async () => {
    let answer: Answer = world();
    stubKalshi(() => answer);
    await nextExamples();
    answer = "fail";
    at(CPI_NOV + 1);
    expect((await nextExamples()).map((e) => e.stock)).toEqual(["TLT", "JPM", "KRE"]);
  });

  it("are none at all, never an error, when Kalshi can't be reached and nothing was kept", async () => {
    stubKalshi(() => "fail");
    await expect(nextExamples()).resolves.toEqual([]);
    stubKalshi(() => "timeout");
    at(NOW + EXAMPLES_RETRY_MS);
    await expect(nextExamples()).resolves.toEqual([]);
  });

  it("leave out a series that lists nothing open, and keep the others", async () => {
    const some = world();
    some.KXPAYROLLS = [];
    stubKalshi(() => some);
    expect((await nextExamples()).map((e) => e.stock)).toEqual(["TLT", "JPM", "QQQ"]);
  });

  it("share one lookup between pages loading at the same time", async () => {
    const requests = stubKalshi(world);
    const [a, b] = await Promise.all([nextExamples(), nextExamples()]);
    expect(a).toEqual(NEXT);
    expect(b).toEqual(NEXT);
    expect(requests).toHaveLength(3);
  });
});

describe("tickerMonth", () => {
  it("reads the month an event ticker names", () => {
    expect(tickerMonth("KXFEDDECISION-27JAN")).toBe("January");
    expect(tickerMonth("KXCPI-26NOV")).toBe("November");
    expect(tickerMonth("KXPAYROLLS-26DEC")).toBe("December");
    expect(tickerMonth("FEDDECISION-24JAN31")).toBe("January");
    expect(tickerMonth("KXRECSSNBER-27")).toBeNull();
  });
});
