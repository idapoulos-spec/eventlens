// Demo mode's switches in the shared components: off without DemoProvider (the real app), on inside
// it, and what they load comes from the demo's own files, never a request. The page-level checks
// (every demo page, its links, and the real pages with demo-looking queries, cookies, and headers)
// are in lib/demo/switch.test.tsx and lib/demo/isolation.test.tsx.

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PanelMessage } from "@/lib/analytics/panel-jobs";
import { demoPage, DEMO_SCAN_DATA } from "@/lib/demo/data";
import { DEMO_BENCHMARK, DEMO_EVENT, DEMO_NOW, DEMO_SCAN, DEMO_SINGLE_MARKETS } from "@/lib/demo/scenarios";
import type { ResearchView } from "@/lib/history/window";
import { ok } from "@/lib/result";
import { DEMO_CONTROLS_NOTE, useDemo, type DemoMode } from "./DemoContext";
import { DemoProvider } from "./DemoProvider";
import { DEMO_SCAN_SOURCE } from "./scanSource";

vi.setConfig({ testTimeout: 120_000 });
vi.mock("server-only", () => ({}));
vi.mock("@/lib/store/db", () => ({ getAppSql: () => null }));
vi.mock("@/components/research/panelJobs", async () => {
  const jobs = await import("@/lib/analytics/panel-jobs");
  const partId = (kind: string, key: string) => `${kind}:${key}`;
  return {
    partId,
    useDelayed: () => false,
    usePanelJobs: (list: Parameters<typeof jobs.runJob>[1][]) => {
      const parts = new Map<string, PanelMessage>();
      const run = jobs.panelRunner();
      for (const job of list) jobs.runJob(run, job, (m) => parts.set(partId(m.kind, m.key), m));
      return parts;
    },
  };
});

let requests: string[];
beforeEach(() => {
  requests = [];
  vi.stubGlobal("fetch", async (input: unknown) => {
    requests.push(String(input));
    throw new Error("The demo must not make requests");
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The strong-link scenario's Research section, with or without demo mode. */
async function research(withDemo: boolean): Promise<string> {
  const { EventResearch } = await import("@/components/event/EventSections");
  const d = demoPage("DEMO-A");
  const element = await EventResearch({
    eventData: Promise.resolve(ok(d.event)),
    stockData: Promise.resolve(ok(d.stock)),
    benchmarkData: Promise.resolve(ok(d.benchmark)),
    longData: Promise.resolve(ok(d.long)),
    stock: "DEMO-A",
    kalshi: DEMO_EVENT,
    view: { benchmark: DEMO_BENCHMARK } as ResearchView,
  });
  return renderToStaticMarkup(withDemo ? <DemoProvider>{element}</DemoProvider> : element);
}

/** The demo's settings, as a component inside DemoProvider sees them. */
function demoMode(): DemoMode {
  let seen: DemoMode | null = null;
  function Probe() {
    seen = useDemo();
    return null;
  }
  renderToStaticMarkup(
    <DemoProvider>
      <Probe />
    </DemoProvider>,
  );
  return seen!;
}

describe("demo mode in Research", () => {
  it("is off without DemoProvider: the real controls, track record, and wording", async () => {
    const html = await research(false);
    expect(html).toContain("Download CSV");
    expect(html).toContain("data-report-controls");
    expect(html).toContain("A one-time replay of");
    expect(html).toContain("Kalshi’s history here comes straight from Kalshi.");
    expect(html).not.toContain(DEMO_CONTROLS_NOTE);
    expect(html).not.toContain("made up");
    expect(html).toContain("using a benchmark fund such as SPY.");
    expect(requests).toEqual([]);
  });

  it("is on inside it: no CSV, freeze, save, or report, no replay, the made-up data said so, and the demo's funds", async () => {
    const html = await research(true);
    expect(html).not.toContain("Download CSV");
    expect(html).not.toContain("data-report-controls");
    expect(html).not.toContain("Freeze at this view");
    expect(html).toContain(DEMO_CONTROLS_NOTE);
    expect(html).not.toContain("A one-time replay of");
    expect(html).toContain("Not shown in the demo");
    expect(html).toContain("The real track record comes from a one-time replay on real market data, not these made-up numbers.");
    expect(html).toContain("Everything here is made up for the demo: no real Kalshi or stock data.");
    expect(html).toContain("The demo’s data never changes, so these numbers stay the same.");
    expect(html).not.toContain("comes straight from Kalshi");
    expect(html).not.toContain("Freeze the view");
    // The benchmark field: the two made-up funds, not the stock search (which asks the server).
    expect(html).toMatch(/<option value="DEMO-MKT" selected="">DEMO-MKT · Made-up Market Fund<\/option>/);
    expect(html).toContain('<option value="DEMO-TECH">DEMO-TECH · Made-up Tech Fund</option>');
    expect(html).toContain("Using <span class=\"font-mono text-ink\">DEMO-MKT</span> · Made-up Market Fund");
    expect(html).not.toContain("Stock or ETF");
    // The glossary's example fund is the demo's.
    expect(html).toContain("using a benchmark fund such as DEMO-MKT.");
    expect(html).not.toMatch(/\bSPY\b/);
    // The same verdict as without it.
    expect(html).toContain("Leans Buy vs. DEMO-MKT");
    expect(requests).toEqual([]);
  });
});

describe("the demo's loaders", () => {
  it("load its benchmarks from its own files, and nothing else", async () => {
    const demo = demoMode();
    expect(demo.benchmarks.map((b) => b.symbol)).toEqual(["DEMO-MKT", "DEMO-TECH"]);
    for (const symbol of ["DEMO-MKT", "DEMO-TECH"]) {
      const r = await demo.loadBenchmark(symbol);
      expect(r.ok && r.data.symbol).toBe(symbol);
      expect(r.ok && r.data.hourly.length).toBeGreaterThan(100);
    }
    for (const symbol of ["SPY", "QQQ", "__proto__", "constructor"]) {
      const r = await demo.loadBenchmark(symbol);
      expect(r.ok).toBe(false);
    }
    expect(requests).toEqual([]);
  });

  it("link only the event's two scenarios, to their demo pages", () => {
    const demo = demoMode();
    expect(demo.pageHref("DEMO-A", DEMO_EVENT)).toBe("/demo/strong-link");
    expect(demo.pageHref("DEMO-B", DEMO_EVENT)).toBe("/demo/no-link");
    expect(demo.pageHref("DEMO-A", DEMO_SINGLE_MARKETS[0])).toBeNull();
    expect(demo.pageHref("NVDA", "KXFEDDECISION-26DEC")).toBeNull();
    expect(demo.pageHref("DEMO-A", "KXFEDDECISION-26DEC")).toBeNull();
  });
});

describe("the demo scan", () => {
  async function runScan() {
    const { ScanRun } = await import("@/components/scan/scanRunner");
    const run = new ScanRun({
      stock: DEMO_SCAN.stock,
      choice: DEMO_SCAN.window,
      resolution: DEMO_SCAN.resolution,
      candidates: DEMO_SCAN_DATA.candidates,
      asOf: DEMO_NOW,
      source: DEMO_SCAN_SOURCE,
    });
    await new Promise<void>((resolve) => {
      const check = () => {
        const s = run.getSnapshot().phase;
        if (s === "done" || s === "failed") resolve();
      };
      run.subscribe(check);
      check();
    });
    return run;
  }

  /** The results card, without its timings (which vary) unless asked for. */
  async function results(run: Awaited<ReturnType<typeof runScan>>, withDemo: boolean, timings = false) {
    const { ScanResults } = await import("@/components/scan/ScanPage");
    const element = (
      <ScanResults run={run} stock={DEMO_SCAN.stock} choice={DEMO_SCAN.window} resolution={DEMO_SCAN.resolution} candidates={DEMO_SCAN_DATA.candidates} asOf={DEMO_NOW} />
    );
    const html = renderToStaticMarkup(withDemo ? <DemoProvider>{element}</DemoProvider> : element);
    return timings ? html : html.replace(/<p class="mt-3 text-xs text-ink-muted">Prices in [\s\S]*?<\/p>/, "");
  }

  it("runs from its own files: only the event survives the corrections", async () => {
    const run = await runScan();
    const snap = run.getSnapshot();
    expect(snap.phase).toBe("done");
    const tickers = DEMO_SCAN_DATA.candidates.map((c) => c.ticker);
    expect([...tickers].sort()).toEqual([DEMO_EVENT, ...DEMO_SINGLE_MARKETS].sort());
    expect(snap.states.every((s) => s.status === "done")).toBe(true);
    expect(tickers[snap.order[0]]).toBe(DEMO_EVENT);
    expect(snap.corrections.map((c, i) => [tickers[i], Boolean(c?.survivesHolm), Boolean(c?.survivesBh)])).toEqual(
      tickers.map((t) => [t, t === DEMO_EVENT, t === DEMO_EVENT]),
    );
    expect(snap.prices?.requests).toBe(0);
    expect(requests).toEqual([]);
    run.dispose();
  });

  it("shows the demo's fund and pages, and no frozen link, save, or report", async () => {
    const run = await runScan();
    const html = await results(run, true);
    expect(html).toContain("Market-adjusted against DEMO-MKT; frozen as of Nov 18, 2026");
    expect(html).toContain("using a benchmark fund such as DEMO-MKT.");
    expect(html).not.toContain("data-report-controls");
    expect(html).toContain(DEMO_CONTROLS_NOTE);
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(["/demo/strong-link"]);
    expect(html.match(/No demo page/g)).toHaveLength(DEMO_SINGLE_MARKETS.length);
    // Without demo mode the same results card is the real app's: SPY, its analysis links, and the controls.
    const real = await results(run, false);
    expect(real).toContain("Market-adjusted against SPY");
    expect(real).toContain("data-report-controls");
    expect(real).toContain('href="/?stock=DEMO-A&amp;kalshi=FEDDECISION-DEMO');
    expect(real).toContain("using a benchmark fund such as SPY.");
    // Its timings: no Twelve Data requests to count in the demo, the real count without it.
    const timed = await results(run, true, true);
    expect(timed).toMatch(/Prices in [\d.]+ s \(made-up data\); first result/);
    expect(timed).not.toContain("Twelve Data");
    expect(await results(run, false, true)).toMatch(/Prices in [\d.]+ s \(0 Twelve Data requests\); first result/);
    run.dispose();
  });

  it("is the same whatever the real date", async () => {
    const first = await runScan();
    const a = await results(first, true);
    first.dispose();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2031, 0, 2, 3));
    const later = await runScan();
    const b = await results(later, true);
    later.dispose();
    expect(b).toBe(a);
  });
});
