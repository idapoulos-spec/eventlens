// The security rule, both ways (decided 2026-12-10): demo mode is turned on only by the /demo
// routes themselves, on the server. No query, cookie, or header turns it on in the real app or off in
// the demo, and nothing under /demo reaches the gated API routes or the database (proxy.test.ts
// covers the gate itself; isolation.test.tsx and imports.test.ts the requests and the database).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PanelMessage } from "@/lib/analytics/panel-jobs";
import { stubWorld, worldEvent, worldMarket } from "@/lib/history/test-world";
import { demoPageFiles, linksIn, renderDemoPage, renderHtml } from "./test-pages";

vi.setConfig({ testTimeout: 300_000 });

const ROOT = path.resolve(__dirname, "../..");

// What a request could carry, as Next's request APIs would give it to any code that asked.
const request = vi.hoisted(() => ({ cookies: new Map<string, string>(), headers: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name) } : undefined), has: (name: string) => request.cookies.has(name), getAll: () => [...request.cookies].map(([name, value]) => ({ name, value })) }),
  headers: async () => new Headers([...request.headers]),
}));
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

/** Demo-looking and app-looking things a visitor could send, to try to switch demo mode either way. */
const DEMO_COOKIES = { demo: "1", "eventlens-demo": "1", "demo-mode": "on" };
const DEMO_HEADERS = { "x-demo": "1", "x-demo-mode": "on", referer: "https://example.test/demo/strong-link", "next-url": "/demo" };
const OFF_COOKIES = { demo: "0", "demo-mode": "off" };
const OFF_HEADERS = { "x-demo": "0", referer: "https://example.test/?stock=NVDA&kalshi=KXFEDDECISION-26DEC", "next-url": "/" };
const APP_QUERY = { stock: "NVDA", kalshi: "KXFEDDECISION-26DEC", demo: "0", bench: "QQQ", asOf: "1760000000000" };

function sending(cookies: Record<string, string>, headers: Record<string, string>) {
  request.cookies = new Map(Object.entries(cookies));
  request.headers = new Map(Object.entries(headers));
}
afterEach(() => sending({}, {}));

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (name === "node_modules" || name.startsWith(".")) return [];
    if (statSync(path.join(ROOT, rel)).isDirectory()) return sourceFiles(rel);
    return /\.(tsx?|jsx?|mjs)$/.test(name) && !/\.test\./.test(name) && !name.startsWith("test-") ? [rel] : [];
  });
}
const APP_SOURCES = ["app", "components", "lib"].flatMap(sourceFiles).concat(["proxy.ts"]);

/** Files that use an identifier by this name in code (not only in an import path or a comment). */
function usersOf(name: string): string[] {
  return APP_SOURCES.filter((file) => {
    const source = readFileSync(path.join(ROOT, file), "utf8");
    if (!source.includes(name)) return false;
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    let found = false;
    const visit = (node: ts.Node) => {
      if (ts.isIdentifier(node) && node.text === name) found = true;
      if (!found) ts.forEachChild(node, visit);
    };
    visit(sf);
    return found;
  });
}

describe("only the /demo routes turn demo mode on, on the server", () => {
  it("the demo context is provided only by DemoProvider, and DemoProvider is rendered only by the demo's layout", () => {
    expect(usersOf("DemoContext").sort()).toEqual(["components/demo/DemoContext.tsx", "components/demo/DemoProvider.tsx"]);
    expect(usersOf("DemoProvider").sort()).toEqual(["app/demo/layout.tsx", "components/demo/DemoProvider.tsx"]);
    // The layout is a server component: no "use client", so no browser code can render it elsewhere.
    expect(readFileSync(path.join(ROOT, "app/demo/layout.tsx"), "utf8")).not.toMatch(/^\s*["']use client["']/m);
  });

  it("nothing in the demo reads the request, and its pages must stay prerendered", async () => {
    const demoSources = APP_SOURCES.filter((f) => /^(app|components|lib)\/demo\//.test(f));
    expect(demoSources.length).toBeGreaterThan(5);
    for (const f of demoSources) {
      expect(readFileSync(path.join(ROOT, f), "utf8"), f).not.toMatch(/searchParams|useSearchParams|useParams|usePathname|cookies\(|headers\(|next\/headers|window\.location|document\.cookie|localStorage|sessionStorage/);
    }
    const layout = await import("@/app/demo/layout");
    expect(layout.dynamic).toBe("error");
    expect(layout.metadata.robots).toEqual({ index: false, follow: false });
  });

  it("the demo has no server endpoint: no route handler under app/demo", () => {
    const all = (dir: string): string[] =>
      readdirSync(path.join(ROOT, dir)).flatMap((n) => (statSync(path.join(ROOT, dir, n)).isDirectory() ? all(`${dir}/${n}`) : [`${dir}/${n}`]));
    expect(all("app/demo").filter((f) => /\/route\.[jt]sx?$/.test(f) || /\/(middleware|proxy)\.[jt]s$/.test(f))).toEqual([]);
    expect(existsSync(path.join(ROOT, "app/api/demo"))).toBe(false);
  });

  it("outside the demo, only the gate and the sign-in page know it exists", () => {
    const outside = APP_SOURCES.filter((f) => !/^(app|components|lib)\/demo\//.test(f));
    const mentions = outside.filter((f) => /from ["'](@\/|\.\.?\/)+(lib|components)?\/?demo\//.test(readFileSync(path.join(ROOT, f), "utf8")));
    // The shared components read the context (useDemo) and render its benchmark field; the gate lets
    // /demo through; the sign-in page links to it.
    expect(mentions.sort()).toEqual([
      "app/login/page.tsx",
      "components/research/MarketAdjustmentCard.tsx",
      "components/research/ResearchPanel.tsx",
      "components/research/useBenchmark.ts",
      "components/scan/ScanPage.tsx",
      "proxy.ts",
    ]);
    for (const f of ["app/page.tsx", "app/scan/page.tsx", "app/studies/page.tsx", "app/layout.tsx"]) {
      expect(readFileSync(path.join(ROOT, f), "utf8"), f).not.toMatch(/demo/i);
    }
  });
});

describe("no query, cookie, or header turns the demo off", () => {
  it.each(demoPageFiles())("%s is the same page whatever the request carries", async (file) => {
    const plain = await renderDemoPage(file);
    sending(OFF_COOKIES, OFF_HEADERS);
    const tried = await renderDemoPage(file, APP_QUERY);
    expect(tried).toBe(plain);
    for (const link of linksIn(tried)) expect(link).toMatch(/^\/demo(\/|$)/);
    expect(tried).not.toContain("NVDA");
  });
});

describe("no query, cookie, or header turns demo mode on in the real app", () => {
  const NOW = Date.UTC(2026, 9, 7, 16, 40, 30);
  const MARKET = worldMarket("KXFEDDECISION-26DEC-H0", { status: "active", open: Date.UTC(2025, 4, 1), close: Date.UTC(2026, 11, 9, 19), archived: false });
  const EVENT = worldEvent("KXFEDDECISION-26DEC", { status: "active", open: Date.UTC(2025, 5, 2, 14), close: Date.UTC(2026, 11, 9, 19), archived: false });

  beforeEach(() => {
    vi.stubEnv("TWELVE_DATA_API_KEY", "k");
    vi.stubEnv("DATABASE_URL", "");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.resetModules();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  /** The real page's sections, rendered as for a request carrying these. */
  async function realPage(kind: "event" | "market") {
    if (kind === "event") {
      stubWorld(EVENT);
      const { EventDashboard } = await import("@/components/event/EventDashboard");
      return renderHtml(<EventDashboard stock="TLT" kalshi="KXFEDDECISION-26DEC" />);
    }
    stubWorld([MARKET]);
    const { Dashboard } = await import("@/components/Dashboard");
    return renderHtml(<Dashboard stock="NVDA" kalshi={MARKET.ticker} />);
  }

  it.each(["event", "market"] as const)("the %s page keeps every real control and the real track record", async (kind) => {
    const plain = await realPage(kind);
    vi.unstubAllGlobals();
    sending(DEMO_COOKIES, DEMO_HEADERS);
    const tried = await realPage(kind);
    expect(tried).toBe(plain);
    for (const html of [plain, tried]) {
      expect(html).toContain("Download CSV");
      expect(html).toContain("data-report-controls");
      expect(html).toContain("A one-time replay of");
      expect(html).not.toContain("made up");
      expect(html).not.toContain("Demo with made-up data");
    }
  });
});
