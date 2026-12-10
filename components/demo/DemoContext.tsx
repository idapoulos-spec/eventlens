"use client";

// Demo mode: the few things shared components do differently on the public demo's pages (app/demo),
// whose data is all made up. It's null everywhere else, so the real app never changes. Only
// DemoProvider sets it, and only app/demo/layout.tsx renders DemoProvider, on the server: no query,
// cookie, or header turns it on or off (lib/demo/switch.test.tsx).

import { createContext, useContext } from "react";
import type { BenchmarkSeries } from "@/lib/market-data/types";
import type { Result } from "@/lib/result";

export interface DemoMode {
  /** The benchmarks Research offers in place of the stock search; the first is the one it opens with. */
  benchmarks: readonly { symbol: string; name: string }[];
  /** Loads one of them from the demo's own files: never a request to the server's API. */
  loadBenchmark: (symbol: string) => Promise<Result<BenchmarkSeries>>;
  /** The demo's page for a stock and a Kalshi ticker, or null when it has none. */
  pageHref: (stock: string, kalshi: string) => string | null;
}

export const DemoContext = createContext<DemoMode | null>(null);

/** The demo's settings on its own pages; null in the real app. */
export function useDemo(): DemoMode | null {
  return useContext(DemoContext);
}

/** A glossary definition as a page shows it: on the demo's pages its example fund is the demo's own. */
export function shownDefinition(definition: string, demo: DemoMode | null): string {
  return demo ? definition.replace("such as SPY", `such as ${demo.benchmarks[0].symbol}`) : definition;
}

/** What stands in for Research's and the scan's freeze, save, report, and CSV controls. */
export const DEMO_CONTROLS_NOTE = "Saving, frozen links, reports, and CSV downloads are in the full app.";
