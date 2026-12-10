import { Suspense } from "react";
import { loadEventAnalysis } from "@/lib/expected/load";
import { formatDateTime } from "@/lib/format";
import { provenanceNote, type ResearchView } from "@/lib/history/window";
import { RememberAnalysis } from "../analysis/RecentAnalyses";
import { EventView, type EventResult, type StockResult } from "./EventSections";

export { EventResearch } from "./EventSections";

/**
 * A whole event against a stock: the event's expected value E now and over time, the outcome
 * probabilities behind it, and Research with ΔE as the Kalshi variable. Laid out like the
 * single-market Dashboard; each section waits only for the data it needs. Research and the stock's
 * history end at the event's first close once it has passed.
 */
export function EventDashboard({ stock, kalshi, view }: { stock: string; kalshi: string; view?: ResearchView }) {
  const data = loadEventAnalysis(stock, kalshi, {
    asOf: view?.asOf ?? null,
    ...(view?.benchmark && { benchmark: view.benchmark }),
  });

  return (
    <EventView
      data={data}
      stock={stock}
      kalshi={kalshi}
      view={view}
      footer={
        <>
          <Suspense fallback={null}>
            <SourcesNote eventData={data.event} stockData={data.stockData} />
          </Suspense>

          <Suspense fallback={null}>
            <RememberRecent eventData={data.event} stockData={data.stockData} kalshi={kalshi} stock={stock} />
          </Suspense>
        </>
      }
    />
  );
}

async function SourcesNote({ eventData, stockData }: { eventData: EventResult; stockData: StockResult }) {
  const [e, s] = await Promise.all([eventData, stockData]);
  const fetchedAt = e.ok ? e.data.fetchedAt : s.ok ? s.data.fetchedAt : null;
  const stored = e.ok ? provenanceNote(e.data.provenance) : null;
  return (
    <p className="text-xs text-ink-muted">
      Sources: Kalshi public market data, Twelve Data.
      {fetchedAt !== null && ` Fetched ${formatDateTime(fetchedAt)}.`}
      {stored !== null && ` ${stored}`} All times are New York time. Data may be delayed.
    </p>
  );
}

// A ticker that doesn't exist, or that the Twelve Data plan doesn't cover, isn't worth coming back to.
const UNUSABLE_TICKER = new Set(["not_found", "plan"]);

async function RememberRecent({ eventData, stockData, kalshi, stock }: { eventData: EventResult; stockData: StockResult; kalshi: string; stock: string }) {
  const [e, s] = await Promise.all([eventData, stockData]);
  if ((!e.ok && UNUSABLE_TICKER.has(e.error.code)) || (!s.ok && UNUSABLE_TICKER.has(s.error.code))) return null;
  return <RememberAnalysis stock={stock} kalshi={kalshi} title={e.ok ? e.data.title : null} />;
}
