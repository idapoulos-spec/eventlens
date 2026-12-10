// The demo's data, from the app's real loaders. The made-up world (world.ts) is served to them as
// Kalshi and Twelve Data answers (test-upstream.ts), with the clock at DEMO_NOW and no data store,
// and what they return is kept in lib/demo/data/: exactly what the real pages and routes would hand
// the components for this world. The demo pages read only those files, so the demo never runs a
// loader, makes a request, or opens a database connection.
//
// This test fails if the files differ from what the loaders return today, e.g. after a loader
// changes. Regenerate them on purpose, and review the diff, with:
//   UPDATE_DEMO_DATA=1 pnpm exec vitest run lib/demo/generate.test.ts

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Result } from "@/lib/result";
import { BENCHMARK_ALIAS, stubDemoWorld } from "./test-upstream";
import { DEMO_ALT_BENCHMARK, DEMO_BENCHMARK, DEMO_EVENT, DEMO_NOW, DEMO_SCAN, DEMO_STOCKS, WORLD_EVENT, type DemoData, type DemoFiles } from "./scenarios";
import { demoWorld } from "./world";

vi.setConfig({ testTimeout: 120_000 });
vi.mock("server-only", () => ({}));
// No data store: every loader reads the world through its requests.
vi.mock("@/lib/store/db", () => ({ getAppSql: () => null }));

const DIR = fileURLToPath(new URL("./data/", import.meta.url));
const UPDATE = process.env.UPDATE_DEMO_DATA === "1";

function value<T>(r: Result<T>, what: string): T {
  if (!r.ok) throw new Error(`${what}: ${r.error.code} ${r.error.message}`);
  return r.data;
}

/** The event's ticker as the demo shows it, and the scan's benchmark as the pretend market. */
function rename(json: string): string {
  let out = json.split(WORLD_EVENT).join(DEMO_EVENT);
  for (const [real, demo] of Object.entries(BENCHMARK_ALIAS)) out = out.split(`"symbol":"${real}"`).join(`"symbol":"${demo}"`);
  return out;
}

let requests: string[] = [];
let built: Record<string, string>;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("COLLECTOR_DATABASE_URL", "");
  vi.stubEnv("TWELVE_DATA_API_KEY", "demo-world-only");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(DEMO_NOW);
  requests = stubDemoWorld(demoWorld());

  const { loadEventAnalysis } = await import("@/lib/expected/load");
  const { getBenchmarkSeries } = await import("@/lib/market-data/benchmark");
  const { tickerCandidates } = await import("@/lib/scan/candidates");
  const { loadCandidateKalshi } = await import("@/lib/scan/load");
  const { getScanPrices } = await import("@/lib/scan/prices");
  const { priceSpan } = await import("@/lib/scan/span");

  built = {};
  const pages = new Map<string, DemoData["page"]>();
  for (const stock of DEMO_STOCKS) {
    // As the event page loads it (EventDashboard), with the pretend market as Research's benchmark.
    const page = loadEventAnalysis(stock, WORLD_EVENT, { benchmark: DEMO_BENCHMARK });
    const [event, stockData, benchmark, long] = await Promise.all([page.event, page.stockData, page.benchmarkData, page.long]);
    pages.set(stock, { event: value(event, "event"), stock: value(stockData, stock), benchmark: value(benchmark!, "benchmark"), long: value(long, "long") });
  }
  // The event, its longer history, and the benchmark don't depend on the stock, so they're kept once.
  const [first, ...others] = [...pages.values()];
  const shared = (p: DemoData["page"]) => JSON.stringify([p.event, p.long, p.benchmark]);
  if (others.some((p) => shared(p) !== shared(first))) throw new Error("The event's data differs between the demo's stocks");
  built["event.json"] = rename(JSON.stringify({ event: first.event, long: first.long } satisfies DemoFiles["event"]));
  for (const [stock, p] of pages) built[`${stock}.json`] = rename(JSON.stringify({ stock: p.stock } satisfies DemoFiles["stock"]));
  // Research's benchmark as the page loads it, and the other one the panel offers, as /api/benchmark answers it.
  const alt = value(await getBenchmarkSeries(DEMO_ALT_BENCHMARK), "benchmark");
  built["benchmarks.json"] = rename(JSON.stringify({ [DEMO_BENCHMARK]: first.benchmark, [DEMO_ALT_BENCHMARK]: alt } satisfies DemoFiles["benchmarks"]));

  // The scan, frozen at DEMO_NOW, as its routes answer it (app/api/scan/*).
  const list = value(await tickerCandidates(DEMO_SCAN.tickers, DEMO_NOW, DEMO_NOW), "candidates");
  const span = priceSpan(list.candidates, DEMO_SCAN.window, DEMO_NOW, DEMO_NOW)!;
  const prices = value(await getScanPrices(DEMO_SCAN.stock, span, DEMO_NOW), "prices");
  const kalshi = await Promise.all(list.candidates.map(async (c) => value(await loadCandidateKalshi(c.ticker, c.kind, false, DEMO_NOW), c.ticker)));
  const scan: DemoFiles["scan"] = { candidates: list.candidates, prices: { ...prices, requests: 0 }, kalshi };
  built["scan.json"] = rename(JSON.stringify(scan));
});

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("the demo's data", () => {
  it("comes only from the made-up world", () => {
    expect(requests.length).toBeGreaterThan(0);
    expect(new Set(requests.map((r) => r.split(" ")[0]))).toEqual(new Set(["api.twelvedata.com", "api.elections.kalshi.com"]));
    for (const json of Object.values(built)) {
      expect(json).not.toContain(WORLD_EVENT);
      expect(json).not.toMatch(/"symbol":"(SPY|QQQ|NVDA|TLT)"/);
    }
  });

  it("is what the real loaders return for it today", () => {
    if (UPDATE) mkdirSync(DIR, { recursive: true });
    for (const [file, json] of Object.entries(built)) {
      const path = `${DIR}${file}`;
      if (UPDATE) writeFileSync(path, json);
      expect(existsSync(path), `${file} is missing: see the top of this file`).toBe(true);
      expect(readFileSync(path, "utf8") === json, `${file} differs from what the loaders return: see the top of this file`).toBe(true);
    }
  });
});
