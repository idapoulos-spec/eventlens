// The demo pages' data: the files lib/demo/generate.test.ts wrote from the app's real loaders and the
// made-up world. Reading them is all the demo does, so it never runs a loader, makes a request, or
// opens a database connection. Server-only, so no browser bundle carries the files: a client
// component gets only what a page hands it.

import "server-only";

import benchmarks from "./data/benchmarks.json";
import demoA from "./data/DEMO-A.json";
import demoB from "./data/DEMO-B.json";
import event from "./data/event.json";
import scan from "./data/scan.json";
import { DEMO_BENCHMARK, type DemoData, type DemoFiles, type Scenario } from "./scenarios";

const EVENT = event as unknown as DemoFiles["event"];
const STOCKS: Record<Scenario["stock"], DemoFiles["stock"]> = {
  "DEMO-A": demoA as unknown as DemoFiles["stock"],
  "DEMO-B": demoB as unknown as DemoFiles["stock"],
};

/** Every benchmark the demo offers, by symbol, as /api/benchmark would answer. */
export const DEMO_BENCHMARK_SERIES = benchmarks as unknown as DemoFiles["benchmarks"];

/** An event page's sections for one of the demo's stocks. */
export function demoPage(stock: Scenario["stock"]): DemoData["page"] {
  return { ...EVENT, stock: STOCKS[stock].stock, benchmark: DEMO_BENCHMARK_SERIES[DEMO_BENCHMARK] };
}

/** The scan's candidates, prices, and each candidate's Kalshi side. */
export const DEMO_SCAN_DATA = scan as unknown as DemoFiles["scan"];
