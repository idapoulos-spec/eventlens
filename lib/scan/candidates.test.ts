import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RawMarket } from "@/lib/kalshi/types";
import { seedMarket } from "@/lib/history/test-fixtures";
import { createTestDb, type TestDb } from "@/lib/store/test-db";
import type * as Candidates from "./candidates";

vi.mock("server-only", () => ({}));
const appSql = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/db", () => ({ getAppSql: appSql }));

const NOW = Date.UTC(2026, 9, 21, 18);
const iso = (ms: number) => new Date(ms).toISOString();

function market(
  ticker: string,
  event: string,
  { open = Date.UTC(2026, 0, 5), close = Date.UTC(2026, 11, 1), volume = "0.00", label = ticker, status = "active" }: { open?: number; close?: number; volume?: string; label?: string; status?: string } = {},
): RawMarket {
  return { ticker, event_ticker: event, title: `${event}?`, yes_sub_title: label, status, open_time: iso(open), close_time: iso(close), volume_fp: volume };
}

let c: typeof Candidates;
let db: TestDb;

beforeEach(async () => {
  vi.resetModules();
  c = await import("./candidates");
  db = await createTestDb();
  appSql.mockReturnValue(null);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  appSql.mockReset();
  await db.close();
});

describe("eventCandidate: one test per event", () => {
  it("tests a Fed decision event on its expected value, ending at its first close once passed", () => {
    const markets = [market("KXFEDDECISION-25DEC-H0", "KXFEDDECISION-25DEC", { close: Date.UTC(2025, 11, 10, 19) }), market("KXFEDDECISION-25DEC-C25", "KXFEDDECISION-25DEC", { open: Date.UTC(2025, 2, 3), close: Date.UTC(2025, 11, 10, 19) })];
    const r = c.eventCandidate({ ticker: "KXFEDDECISION-25DEC", series: "KXFEDDECISION", title: "Fed decision in Dec 2025", markets }, true, NOW);
    expect(r.ok && r.data).toMatchObject({ ticker: "KXFEDDECISION-25DEC", kind: "event", end: Date.UTC(2025, 11, 10, 19), start: Date.UTC(2025, 2, 3), picked: null, stored: true });
  });

  it("tests a one-market event on that market", () => {
    const r = c.eventCandidate({ ticker: "KXRECSSNBER-26", series: "KXRECSSNBER", title: "Recession in 2026?", markets: [market("KXRECSSNBER-26", "KXRECSSNBER-26")] }, false, NOW);
    expect(r.ok && r.data).toMatchObject({ ticker: "KXRECSSNBER-26", kind: "market", event: "KXRECSSNBER-26", picked: null, end: null });
  });

  it("tests any other event on its outcome with the highest lifetime volume, ties to the first ticker", () => {
    const markets = [market("KXU3-26OCT-T0.2", "KXU3-26OCT", { volume: "120.00" }), market("KXU3-26OCT-T0.3", "KXU3-26OCT", { volume: "950.00", label: "Above 0.3%" }), market("KXU3-26OCT-T0.4", "KXU3-26OCT", { volume: "950.00" })];
    const r = c.eventCandidate({ ticker: "KXU3-26OCT", series: "KXU3", title: "Unemployment in October", markets }, false, NOW);
    expect(r.ok && r.data).toMatchObject({ ticker: "KXU3-26OCT-T0.3", kind: "market", label: "Above 0.3%", picked: { outcomes: 3, open: 3 } });
    // Kalshi's older integer field counts when the fixed-point one is missing.
    expect(c.pickOutcome([markets[0], { ...markets[1], ticker: "KXU3-26OCT-OLD", volume_fp: undefined, volume: 5_000 }]).ticker).toBe("KXU3-26OCT-OLD");
  });

  it("picks among an open event's open outcomes only, even when a closed one traded more", () => {
    const event = "KXVERARELEASE-VERARUBIN";
    const markets = [
      // The most traded outcome closed last month; another passed its close but is still listed active; one isn't trading yet.
      market(`${event}-26OCT01`, event, { close: Date.UTC(2026, 8, 30), volume: "9000.00", status: "closed" }),
      market(`${event}-26OCT15`, event, { close: Date.UTC(2026, 9, 15), volume: "5000.00" }),
      market(`${event}-27JAN01`, event, { close: Date.UTC(2026, 11, 31), volume: "400.00" }),
      market(`${event}-27APR01`, event, { close: Date.UTC(2027, 2, 31), volume: "700.00" }),
      market(`${event}-27JUL01`, event, { close: Date.UTC(2027, 5, 30), volume: "9999.00", status: "initialized" }),
    ];
    const r = c.eventCandidate({ ticker: event, series: "KXVERARELEASE", title: "When will NVIDIA release Vera Rubin?", markets }, false, NOW);
    expect(r.ok && r.data).toMatchObject({ ticker: `${event}-27APR01`, kind: "market", end: null, picked: { outcomes: 5, open: 2 } });
    expect(c.isOpenOutcome(markets[1], NOW)).toBe(false);
    expect(c.isOpenOutcome(markets[4], NOW)).toBe(false);
  });

  it("keeps the most traded of every outcome once all of an event's outcomes have closed", () => {
    const event = "KXIPOOPENAI";
    const closed = Date.UTC(2026, 7, 31);
    const markets = [
      market(`${event}-26SEP01`, event, { close: closed, volume: "800.00", status: "finalized" }),
      market(`${event}-26DEC01`, event, { close: closed, volume: "2500.00", status: "finalized" }),
      market(`${event}-27MAR01`, event, { close: closed, volume: "100.00", status: "closed" }),
    ];
    const r = c.eventCandidate({ ticker: event, series: "KXIPOOPENAI", title: "When will OpenAI announce an IPO?", markets }, true, NOW, true);
    expect(r.ok && r.data).toMatchObject({ ticker: `${event}-26DEC01`, end: closed, picked: { outcomes: 3, open: null } });
    expect(c.pickEventOutcome(markets, NOW)).toEqual({ market: markets[1], open: null });
  });

  it("ends a market's window at its close only with the store on, as its page does", () => {
    const m = market("KXU3-25SEP", "KXU3-25SEP", { close: Date.UTC(2025, 9, 1) });
    const on = c.eventCandidate({ ticker: "KXU3-25SEP", series: "KXU3", title: "Unemployment", markets: [m] }, true, NOW, true);
    const off = c.eventCandidate({ ticker: "KXU3-25SEP", series: "KXU3", title: "Unemployment", markets: [m] }, true, NOW, false);
    expect(on.ok && on.data.end).toBe(Date.UTC(2025, 9, 1));
    expect(off.ok && off.data.end).toBeNull();
  });

  it("can't test an event with no markets", () => {
    expect(c.eventCandidate({ ticker: "KXX-1", series: "KXX", title: "X", markets: [] }, false, NOW).ok).toBe(false);
  });
});

describe("CPI events", () => {
  const cpi = (event: string, strikes: number) =>
    Array.from({ length: strikes }, (_, i) => market(`${event}-T0.${i}`, event, { label: `Above 0.${i}%`, close: Date.UTC(2026, 11, 10, 18) }));

  it("are tested as a whole event, on their expected value", () => {
    const r = c.eventCandidate({ ticker: "KXCPI-26NOV", series: "KXCPI", title: "CPI in November", markets: cpi("KXCPI-26NOV", 6) }, false, NOW);
    expect(r.ok && r.data).toMatchObject({ ticker: "KXCPI-26NOV", kind: "event" });
  });

  it("end at the release even if Kalshi closes them later, so the scan never reads the number itself", () => {
    const r = c.eventCandidate({ ticker: "KXCPI-26NOV", series: "KXCPI", title: "CPI in November", markets: cpi("KXCPI-26NOV", 6) }, true, Date.UTC(2026, 11, 11), true);
    // Dec 10, 8:30 AM EST, though the markets close at 1 PM.
    expect(r.ok && r.data.end).toBe(Date.UTC(2026, 11, 10, 13, 30));
  });

  it("are skipped with the reason when the rules leave them out", () => {
    const short = c.eventCandidate({ ticker: "CPI-22FEB", series: "KXCPI", title: "CPI", markets: cpi("CPI-22FEB", 4) }, true, NOW);
    expect(short.ok ? null : short.error).toMatchObject({ code: "left_out", message: expect.stringContaining("only 4 strikes") });
    const shutdown = c.eventCandidate({ ticker: "KXCPI-25OCT", series: "KXCPI", title: "CPI", markets: cpi("KXCPI-25OCT", 6) }, true, NOW);
    expect(shutdown.ok ? null : shutdown.error).toMatchObject({ code: "left_out" });
  });
});

describe("jobs events", () => {
  const jobs = (event: string, strikes: number, close = Date.UTC(2026, 11, 4, 13, 29)) =>
    Array.from({ length: strikes }, (_, i) => market(`${event}-T${i * 25000}`, event, { label: `Above ${(i * 25000).toLocaleString("en-US")}`, close }));

  it("are tested as a whole event, ending at the 8:30 AM release even if Kalshi closes them later", () => {
    const r = c.eventCandidate({ ticker: "KXPAYROLLS-26DEC", series: "KXPAYROLLS", title: "Jobs in December", markets: jobs("KXPAYROLLS-26DEC", 7, Date.UTC(2027, 0, 8, 18)) }, true, Date.UTC(2027, 0, 9), true);
    // BLS's Jan 8, 2027 release, 8:30 AM EST, though the markets close at 1 PM.
    expect(r.ok && r.data).toMatchObject({ ticker: "KXPAYROLLS-26DEC", kind: "event", end: Date.UTC(2027, 0, 8, 13, 30) });
  });

  it("are skipped with the reason when the rules leave them out", () => {
    const shutdown = c.eventCandidate({ ticker: "KXPAYROLLS-25SEP", series: "KXPAYROLLS", title: "Jobs", markets: jobs("KXPAYROLLS-25SEP", 7) }, true, NOW);
    expect(shutdown.ok ? null : shutdown.error).toMatchObject({ code: "left_out", message: expect.stringContaining("shutdown") });
    const short = c.eventCandidate({ ticker: "PROLLS-23MAR", series: "KXPAYROLLS", title: "Jobs", markets: jobs("PROLLS-23MAR", 4) }, true, NOW);
    expect(short.ok ? null : short.error).toMatchObject({ code: "left_out", message: expect.stringContaining("only 4 strikes") });
  });
});

describe("seriesCandidates", () => {
  it("lists a series' open events, one candidate each, earliest close first", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const url = new URL(String(input));
      calls.push(`${url.pathname} ${url.searchParams.get("series_ticker")} ${url.searchParams.get("status")}`);
      return Response.json({
        events: [
          { event_ticker: "KXU3-26NOV", series_ticker: "KXU3", title: "Unemployment in November", markets: [market("KXU3-26NOV-T0.3", "KXU3-26NOV", { close: Date.UTC(2026, 11, 10) })] },
          { event_ticker: "KXU3-26OCT", series_ticker: "KXU3", title: "Unemployment in October", markets: [market("KXU3-26OCT-T0.2", "KXU3-26OCT", { close: Date.UTC(2026, 10, 12), volume: "3.00" }), market("KXU3-26OCT-T0.3", "KXU3-26OCT", { close: Date.UTC(2026, 10, 12), volume: "9.00" })] },
        ],
        cursor: "",
      });
    });
    const list = await c.seriesCandidates("KXU3", { settled: false }, NOW);
    expect(calls).toEqual(["/trade-api/v2/events KXU3 open"]);
    expect(list.ok && list.data.candidates.map((x) => x.ticker)).toEqual(["KXU3-26NOV-T0.3", "KXU3-26OCT-T0.3"]);
    expect(list.ok && list.data.truncated).toBe(false);
  });
});

describe("storedCandidates", () => {
  it("lists every stored event, settled ones included, from the store alone", async () => {
    for (const [ticker, event, close] of [
      ["KXFEDDECISION-25DEC-H0", "KXFEDDECISION-25DEC", Date.UTC(2025, 11, 10, 19)],
      ["KXFEDDECISION-25DEC-C25", "KXFEDDECISION-25DEC", Date.UTC(2025, 11, 10, 19)],
      ["KXFEDDECISION-26DEC-H0", "KXFEDDECISION-26DEC", Date.UTC(2026, 11, 9, 19)],
    ] as const) {
      await seedMarket(db.sql, { ticker, status: close < NOW ? "finalized" : "active", openTime: Date.UTC(2025, 2, 3), closeTime: close, raw: market(ticker, event, { open: Date.UTC(2025, 2, 3), close }) });
    }
    vi.stubGlobal("fetch", async () => {
      throw new Error("no live requests");
    });
    const list = await db.asRole("eventlens_app", (sql) => {
      appSql.mockReturnValue(sql);
      return c.storedCandidates(null, NOW);
    });
    expect(list.ok && list.data.candidates.map((x) => [x.ticker, x.kind, x.end])).toEqual([
      ["KXFEDDECISION-25DEC", "event", Date.UTC(2025, 11, 10, 19)],
      ["KXFEDDECISION-26DEC", "event", null],
    ]);
  });

  it("says so without a store", async () => {
    const list = await c.storedCandidates(null, NOW);
    expect(!list.ok && list.error.code).toBe("no_store");
  });
});
