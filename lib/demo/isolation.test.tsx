// At run time the demo makes no request and never reaches the database: every demo page is rendered
// whole (its layout, every section, the Research panel's background parts), its scan run to the end,
// and every benchmark it offers loaded, while fetch throws and records each call, the database
// modules and Next's request APIs are spies, and the secrets they'd use are set to values that would
// switch them on. Also: the banner, once, at the top of every page, and its links stay in the demo.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PanelMessage } from "@/lib/analytics/panel-jobs";
import { DEMO_BANNER } from "@/components/demo/DemoChrome";
import { demoPageFiles, linksIn, renderDemoPage, routeOf, textOf } from "./test-pages";

vi.setConfig({ testTimeout: 120_000 });

const touched = vi.hoisted(() => [] as string[]);
const spy = vi.hoisted(
  () =>
    (name: string) =>
    (...args: unknown[]) => {
      touched.push(`${name}(${args.length} args)`);
      throw new Error(`The demo must not call ${name}`);
    },
);

vi.mock("server-only", () => ({}));
vi.mock("@/lib/store/db", () => ({ APP_QUERY_TIMEOUT_MS: 2500, getAppSql: spy("getAppSql"), openCollectorSql: spy("openCollectorSql"), openOwnerSql: spy("openOwnerSql") }));
vi.mock("@/lib/store/sql", () => ({ httpSql: spy("httpSql"), poolSql: spy("poolSql"), pgliteSql: spy("pgliteSql") }));
vi.mock("@neondatabase/serverless", () => ({ neon: spy("neon"), Pool: spy("Pool"), Client: spy("Client"), neonConfig: {} }));
vi.mock("next/headers", () => ({ cookies: spy("cookies"), headers: spy("headers"), draftMode: spy("draftMode") }));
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

const requests: string[] = [];
beforeAll(() => {
  // Values that would turn the store and Twelve Data on, if anything reached them.
  vi.stubEnv("DATABASE_URL", "postgres://demo-sentinel:demo-sentinel@127.0.0.1:9/demo-sentinel");
  vi.stubEnv("COLLECTOR_DATABASE_URL", "postgres://demo-sentinel:demo-sentinel@127.0.0.1:9/demo-sentinel");
  vi.stubEnv("TWELVE_DATA_API_KEY", "demo-sentinel");
  vi.stubGlobal("fetch", async (input: unknown) => {
    requests.push(String(input));
    throw new Error("The demo must not make requests");
  });
  vi.stubGlobal("XMLHttpRequest", spy("XMLHttpRequest"));
  vi.stubGlobal("WebSocket", spy("WebSocket"));
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
beforeEach(() => {
  expect(requests).toEqual([]);
  expect(touched).toEqual([]);
});

const PAGES = demoPageFiles();

describe("the demo's pages", () => {
  it("are the ones the demo links to", () => {
    expect(PAGES.map(routeOf).sort()).toEqual(["/demo", "/demo/no-link", "/demo/scan", "/demo/strong-link"]);
  });

  it.each(PAGES)("%s renders whole with no request and no database", async (file) => {
    const html = await renderDemoPage(file);
    expect(requests).toEqual([]);
    expect(touched).toEqual([]);

    // The banner: once, before anything else on the page.
    expect(html.split(DEMO_BANNER)).toHaveLength(2);
    expect(html.indexOf(DEMO_BANNER)).toBeLessThan(html.indexOf("<header"));
    expect(html.indexOf(DEMO_BANNER)).toBeLessThan(html.indexOf("<h1"));

    // Every link stays in the demo, and nothing loads from anywhere else.
    for (const link of linksIn(html)) expect(link, file).toMatch(/^\/demo(\/|$)/);

    // The wording rule: prices are chances, never odds. And no real Kalshi series by name.
    const text = textOf(html);
    expect(text).not.toMatch(/\bodds\b/i);
    expect(text).not.toMatch(/\bKX[A-Z]{3,}/);
    // Nor what only real data could say: live books, a data plan, Twelve Data, or SPY.
    expect(text).not.toMatch(/live books|free data plan|Twelve Data|\bSPY\b/);
  });

  it("show the scenarios' verdicts", async () => {
    const strong = textOf(await renderDemoPage("app/demo/strong-link/page.tsx"));
    expect(strong).toContain("Evidence: Strong");
    expect(strong).toContain("Leans Buy vs. DEMO-MKT · Moderate evidence");
    const none = textOf(await renderDemoPage("app/demo/no-link/page.tsx"));
    expect(none).toContain("Evidence: No clear link");
    expect(none).toContain("No signal · No clear lead");
    for (const t of [strong, none]) {
      expect(t).toContain("Made-up data, Nov 18, 3:40 PM EST");
      expect(t).toContain("So far today; made-up data");
      expect(t).toContain("using a benchmark fund such as DEMO-MKT.");
      expect(t).toContain("Not shown in the demo");
      expect(t).toContain("Sources: made-up data, fixed at Nov 18, 2026, 3:40 PM");
      expect(t).not.toContain("A one-time replay of");
      expect(t).not.toContain("Download CSV");
    }
    expect(requests).toEqual([]);
    expect(touched).toEqual([]);
  });

  it("run the scan and load every benchmark from their own files", async () => {
    const { ScanRun } = await import("@/components/scan/scanRunner");
    const { DEMO_SCAN_SOURCE } = await import("@/components/demo/scanSource");
    const { DEMO_SCAN_DATA } = await import("./data");
    const { DEMO_NOW, DEMO_SCAN, DEMO_BENCHMARKS } = await import("./scenarios");
    const run = new ScanRun({ stock: DEMO_SCAN.stock, choice: DEMO_SCAN.window, resolution: DEMO_SCAN.resolution, candidates: DEMO_SCAN_DATA.candidates, asOf: DEMO_NOW, source: DEMO_SCAN_SOURCE });
    await new Promise<void>((resolve) => {
      const check = () => ["done", "failed"].includes(run.getSnapshot().phase) && resolve();
      run.subscribe(check);
      check();
    });
    expect(run.getSnapshot().phase).toBe("done");
    run.dispose();

    const { renderToStaticMarkup } = await import("react-dom/server");
    const { DemoProvider } = await import("@/components/demo/DemoProvider");
    const { useDemo } = await import("@/components/demo/DemoContext");
    let demo: ReturnType<typeof useDemo> = null;
    const Probe = () => ((demo = useDemo()), null);
    renderToStaticMarkup(
      <DemoProvider>
        <Probe />
      </DemoProvider>,
    );
    for (const b of DEMO_BENCHMARKS) expect((await demo!.loadBenchmark(b.symbol)).ok).toBe(true);

    expect(requests).toEqual([]);
    expect(touched).toEqual([]);
  });
});
