"use client";

// Turns demo mode on for everything inside it. Rendered only by app/demo/layout.tsx.

import type { ReactNode } from "react";
import { DEMO_PATH } from "@/lib/demo/paths";
import { DEMO_BENCHMARKS, DEMO_EVENT, SCENARIOS, type DemoFiles } from "@/lib/demo/scenarios";
import { fail, ok } from "@/lib/result";
import { DemoContext, type DemoMode } from "./DemoContext";

const DEMO: DemoMode = {
  benchmarks: DEMO_BENCHMARKS,
  // From the page's own scripts, loaded only when another benchmark is picked.
  loadBenchmark: async (symbol) => {
    const all = (await import("@/lib/demo/data/benchmarks.json")).default as unknown as DemoFiles["benchmarks"];
    const series = Object.hasOwn(all, symbol) ? all[symbol] : undefined;
    return series ? ok(series) : fail("not_found", `The demo has only ${DEMO_BENCHMARKS.map((b) => b.symbol).join(" and ")}.`);
  },
  pageHref: (stock, kalshi) => {
    const scenario = kalshi === DEMO_EVENT ? SCENARIOS.find((s) => s.stock === stock) : undefined;
    return scenario ? `${DEMO_PATH}/${scenario.slug}` : null;
  },
};

export function DemoProvider({ children }: { children: ReactNode }) {
  return <DemoContext value={DEMO}>{children}</DemoContext>;
}
