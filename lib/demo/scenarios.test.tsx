// What the demo's fixed scenarios show, frozen: a strong link with a lean, and no link. Research is
// rendered as the server renders it, from the generated data, with its background parts (the
// detectable size, leave-one-out, and the signal's check) run at once, as in
// components/plain/accuracy.test.tsx. The same page whatever the real date, since the demo's clock
// is fixed.

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PanelMessage } from "@/lib/analytics/panel-jobs";
import type { ResearchView } from "@/lib/history/window";
import { ok } from "@/lib/result";
import { demoPage } from "./data";
import { DEMO_BENCHMARK, DEMO_EVENT, SCENARIOS, type Scenario } from "./scenarios";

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

afterEach(() => {
  vi.useRealTimers();
});

/** The scenario's Research section, as its page opens it (90 days, hourly, adjusted for DEMO-MKT) or at another view. */
async function research(stock: Scenario["stock"], view: Partial<ResearchView> = {}): Promise<string> {
  const { EventResearch } = await import("@/components/event/EventDashboard");
  const d = demoPage(stock);
  const element = await EventResearch({
    eventData: Promise.resolve(ok(d.event)),
    stockData: Promise.resolve(ok(d.stock)),
    benchmarkData: Promise.resolve(ok(d.benchmark)),
    longData: Promise.resolve(ok(d.long)),
    stock,
    kalshi: DEMO_EVENT,
    view: { benchmark: DEMO_BENCHMARK, ...view } as ResearchView,
  });
  return renderToStaticMarkup(element);
}

/** The bottom-line card's words, tags dropped. */
function card(html: string): string {
  const section = /<section data-plain-english[\s\S]*?<\/section>/.exec(html);
  if (!section) throw new Error("no bottom-line card");
  return section[0].replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "’").replace(/\s+/g, " ");
}

const scenario = (slug: Scenario["slug"]) => SCENARIOS.find((s) => s.slug === slug)!;

describe("the demo's scenarios", () => {
  it("a strong link: rated Strong, with the experimental signal leaning Buy at Moderate evidence", async () => {
    const text = card(await research(scenario("strong-link").stock));
    expect(text).toContain("Evidence: Strong");
    expect(text).toContain("Yes, in this window.");
    expect(text).toContain("Experimental signal Leans Buy vs. DEMO-MKT · Moderate evidence");
    expect(text).toContain("Kalshi moves first: Yes, by 1 hr");
    expect(text).toContain("Stability: Stable");
    expect(text).toContain("Recent move: +1.0 bp in 1 hr");
  });

  it("no link: No clear link, and no signal", async () => {
    const text = card(await research(scenario("no-link").stock));
    expect(text).toContain("Evidence: No clear link");
    expect(text).toContain("Not clearly.");
    expect(text).toContain("Experimental signal No signal · No clear lead");
  });

  it("says less where the data are thinner: the strong link at 30 days hourly is weaker, and has no lean", async () => {
    const text = card(await research(scenario("strong-link").stock, { window: 30, resolution: "hourly" }));
    expect(text).toContain("Evidence: Weak");
    expect(text).toContain("Experimental signal No signal");
  });

  it("is the same page whatever the real date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const pages = [];
    for (const now of [Date.UTC(2026, 11, 10), Date.UTC(2027, 5, 1, 15), Date.UTC(2031, 0, 2, 3)]) {
      vi.setSystemTime(now);
      pages.push(await research("DEMO-A"));
    }
    expect(pages[1]).toBe(pages[0]);
    expect(pages[2]).toBe(pages[0]);
  });
});
