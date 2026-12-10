// The demo scan's data: what the scan routes answer for the made-up world, as
// lib/demo/generate.test.ts wrote it, loaded with the page's own scripts when the scan starts.

import type { DemoFiles } from "@/lib/demo/scenarios";
import type { ScanSource } from "../scan/scanRunner";

const data = () => import("@/lib/demo/data/scan.json").then((m) => m.default as unknown as DemoFiles["scan"]);

export const DEMO_SCAN_SOURCE: ScanSource = {
  prices: async () => (await data()).prices,
  kalshi: async (candidate) => {
    const scan = await data();
    const i = scan.candidates.findIndex((c) => c.ticker === candidate.ticker);
    if (i < 0) throw new Error(`${candidate.ticker} isn’t in the demo.`);
    return scan.kalshi[i];
  },
};
