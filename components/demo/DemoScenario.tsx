// One of the demo's event pages: the real event page's sections (EventView), given the made-up
// data the app's own loaders produced for it (lib/demo/data). Nothing here loads anything.

import { EventView, type EventPageData } from "../event/EventSections";
import { demoPage } from "@/lib/demo/data";
import { DEMO_BENCHMARK, DEMO_EVENT, SCENARIOS, type Scenario } from "@/lib/demo/scenarios";
import { ok } from "@/lib/result";
import { DemoSourcesNote } from "./DemoChrome";

export function DemoScenario({ slug }: { slug: Scenario["slug"] }) {
  const scenario = SCENARIOS.find((s) => s.slug === slug)!;
  const d = demoPage(scenario.stock);
  const data: EventPageData = {
    event: Promise.resolve(ok(d.event)),
    stockData: Promise.resolve(ok(d.stock)),
    benchmarkData: Promise.resolve(ok(d.benchmark)),
    long: Promise.resolve(ok(d.long)),
  };
  return (
    <>
      <div className="mb-5 sm:mb-6">
        <h1 className="text-xl font-semibold tracking-tight">
          {scenario.title}: <span className="font-mono">{scenario.stock}</span> vs. a made-up Fed decision
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm text-ink-secondary">{scenario.summary}</p>
      </div>
      <EventView data={data} stock={scenario.stock} kalshi={DEMO_EVENT} view={{ window: null, resolution: null, benchmark: DEMO_BENCHMARK }} footer={<DemoSourcesNote />} madeUp />
    </>
  );
}
