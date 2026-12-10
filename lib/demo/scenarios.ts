// The demo's fixed scenarios and the made-up names in them. Pure constants and types, shared by the
// demo pages, the made-up world that generates their data (world.ts), and the tests.

import type { EventAnalysis } from "@/lib/expected/types";
import type { LongMarks } from "@/lib/expected/load";
import type { WindowChoice } from "@/lib/history/window";
import type { StockAnalysis } from "@/lib/market-data/twelve-data";
import type { BenchmarkSeries } from "@/lib/market-data/types";
import type { ScanCandidate, ScanKalshi, ScanPrices } from "@/lib/scan/types";

/** The demo's "now", for ever: Wednesday, Nov 18, 2026, 3:40 PM New York, while the market is open. */
export const DEMO_NOW = Date.UTC(2026, 10, 18, 20, 40);

/** The pretend Fed-style event, as the demo shows it. */
export const DEMO_EVENT = "FEDDECISION-DEMO";
/**
 * The same event inside the made-up world, in the form a Fed decision event's ticker takes so the
 * real loaders read it as one (lib/expected/series.ts); the generated data names it DEMO_EVENT.
 */
export const WORLD_EVENT = "FEDDECISION-26DEC";

/** The pretend market fund (Research's default benchmark in the demo) and the other one offered. */
export const DEMO_BENCHMARK = "DEMO-MKT";
export const DEMO_ALT_BENCHMARK = "DEMO-TECH";
export const DEMO_BENCHMARKS = [
  { symbol: DEMO_BENCHMARK, name: "Made-up Market Fund" },
  { symbol: DEMO_ALT_BENCHMARK, name: "Made-up Tech Fund" },
] as const;

export interface Scenario {
  /** Its page: /demo/<slug>. */
  slug: "strong-link" | "no-link";
  /** The pretend stock compared with the event. */
  stock: "DEMO-A" | "DEMO-B";
  /** The landing page's card. */
  title: string;
  summary: string;
}

export const SCENARIOS: Scenario[] = [
  {
    slug: "strong-link",
    stock: "DEMO-A",
    title: "A strong link",
    summary: "Made-up Company A was built to move with the event’s expected rate change, the same hour and an hour later. See what EventLens finds, and what its experimental signal says.",
  },
  {
    slug: "no-link",
    stock: "DEMO-B",
    title: "No link",
    summary: "Made-up Company B moves only with the pretend market and its own noise. The same event, the same checks, and what they say when there’s nothing to find.",
  },
];

export const DEMO_STOCKS = SCENARIOS.map((s) => s.stock);

/** The pretend yes/no markets the scan also tests, none of them linked to any stock. */
export const DEMO_SINGLE_MARKETS = [
  "DEMOSNOW-26DEC01-T6",
  "DEMOFERRY-26DEC-T90",
  "DEMOFAIR-26DEC-T10K",
  "DEMOBOOK-26NOV-Y",
  "DEMOPARK-26DEC-Y",
  "DEMOVOTE-26DEC-Y",
  "DEMOFARE-26DEC-T5",
] as const;

/** The scan: Made-up Company A against the event and the seven markets, 90 days hourly, frozen at DEMO_NOW. */
export const DEMO_SCAN = {
  stock: "DEMO-A",
  window: 90 as WindowChoice,
  resolution: "hourly" as const,
  tickers: [WORLD_EVENT, ...DEMO_SINGLE_MARKETS],
};

/** What a demo page's sections take: the real loaders' output for the made-up world. */
export interface DemoData {
  /** An event page's sections, for one stock. */
  page: { event: EventAnalysis; stock: StockAnalysis; benchmark: BenchmarkSeries; long: LongMarks | null };
  /** The scan, as its routes answer it; the Twelve Data request count is 0. */
  scan: { candidates: ScanCandidate[]; prices: ScanPrices; kalshi: ScanKalshi[] };
}

/** The generated files (lib/demo/data/), each written once by generate.test.ts. */
export interface DemoFiles {
  /** event.json: the event and its longer history, the same for every stock. */
  event: Pick<DemoData["page"], "event" | "long">;
  /** <stock>.json. */
  stock: Pick<DemoData["page"], "stock">;
  /** benchmarks.json: Research's benchmark, as the page loads it, and the other one offered, as /api/benchmark answers. */
  benchmarks: Record<string, BenchmarkSeries>;
  /** scan.json. */
  scan: DemoData["scan"];
}
