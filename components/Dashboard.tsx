import { Suspense, type ReactNode } from "react";
import { alignSeries } from "@/lib/analytics";
import { formatDateTime } from "@/lib/format";
import { loadAnalysis } from "@/lib/history/analysis";
import type { ResearchHistory } from "@/lib/history/types";
import { provenanceNote, type ResearchView } from "@/lib/history/window";
import type { KalshiOverview } from "@/lib/kalshi";
import type { StockAnalysis } from "@/lib/market-data";
import type { Result } from "@/lib/result";
import { RememberAnalysis } from "./analysis/RecentAnalyses";
import { ComparisonChart } from "./charts/ComparisonChart";
import { SingleSeriesChart } from "./charts/SingleSeriesChart";
import { tradingDayClose } from "./charts/time";
import { KalshiPanel } from "./KalshiPanel";
import { Research, ResearchCard } from "./Research";
import { StockPanel } from "./StockPanel";
import { Card, Notice } from "./ui";

type KalshiResult = Promise<Result<KalshiOverview>>;
type StockResult = Promise<Result<StockAnalysis>>;

/**
 * Starts every data request at once. Each section waits only for the data it
 * needs, so a slow Kalshi response never hides the stock data, or vice versa.
 * While a section loads, its card already shows its title, and a placeholder
 * the size of its content, so the page doesn't jump as sections arrive; each
 * section then fades in over its placeholder.
 */
export function Dashboard({ stock, kalshi, view }: { stock: string; kalshi: string; view?: ResearchView }) {
  const { kalshiData, stockData, researchHistory, benchmarkData, longHistory } = loadAnalysis(stock, kalshi, {
    asOf: view?.asOf ?? null,
    ...(view?.benchmark && { benchmark: view.benchmark }),
  });

  return (
    <div className="grid gap-4 sm:gap-5">
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        <Suspense fallback={<PanelSkeleton title={<KalshiTitle ticker={kalshi} />} label="Loading Kalshi market" stats={8} />}>
          <Reveal>
            <KalshiSummary data={kalshiData} ticker={kalshi} />
          </Reveal>
        </Suspense>
        <Suspense fallback={<PanelSkeleton title={<StockTitle symbol={stock} />} label="Loading stock data" stats={4} />}>
          <Reveal>
            <StockSummary data={stockData} symbol={stock} />
          </Reveal>
        </Suspense>
      </div>

      <Suspense
        fallback={
          <ComparisonCard kalshi={kalshi} stock={stock}>
            <ComparisonSkeleton />
          </ComparisonCard>
        }
      >
        <Reveal>
          <Comparison kalshiData={kalshiData} stockData={stockData} kalshi={kalshi} stock={stock} />
        </Reveal>
      </Suspense>

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        <Suspense
          fallback={
            <KalshiHistoryCard>
              <ChartSkeleton label="Loading probability history" className="h-64" />
            </KalshiHistoryCard>
          }
        >
          <Reveal>
            <KalshiHistory data={kalshiData} />
          </Reveal>
        </Suspense>
        <Suspense
          fallback={
            <StockHistoryCard stock={stock}>
              <ChartSkeleton label="Loading price history" className="h-64" />
            </StockHistoryCard>
          }
        >
          <Reveal>
            <StockHistory data={stockData} stock={stock} />
          </Reveal>
        </Suspense>
      </div>

      <Suspense
        fallback={
          <ResearchCard>
            <ChartSkeleton label="Loading research" className="h-72" />
          </ResearchCard>
        }
      >
        <Reveal>
          <Research
            kalshiData={kalshiData}
            stockData={stockData}
            historyData={researchHistory}
            longData={longHistory}
            benchmarkData={benchmarkData}
            stock={stock}
            kalshi={kalshi}
            view={view}
          />
        </Reveal>
      </Suspense>

      <Suspense fallback={null}>
        <SourcesNote kalshiData={kalshiData} stockData={stockData} historyData={researchHistory} />
      </Suspense>

      <Suspense fallback={null}>
        <RememberRecent kalshiData={kalshiData} stockData={stockData} kalshi={kalshi} stock={stock} />
      </Suspense>
    </div>
  );
}

/**
 * Fades a section in as its data arrives, rather than letting it pop in over its
 * placeholder. As a grid, it keeps the card stretched to its row's height.
 */
function Reveal({ children }: { children: ReactNode }) {
  return <div className="grid transition-opacity duration-300 ease-out starting:opacity-0">{children}</div>;
}

// ---- Card titles, shared by each section's loading, error, and loaded states ----

function KalshiTitle({ ticker }: { ticker: string }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-series-kalshi" />
      Kalshi · <span className="font-mono">{ticker}</span>
    </span>
  );
}

function StockTitle({ symbol }: { symbol: string }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-series-stock" />
      Stock · <span className="font-mono">{symbol}</span>
    </span>
  );
}

function ComparisonCard({ kalshi, stock, children }: { kalshi: string; stock: string; children: ReactNode }) {
  return (
    <Card title="Event probability vs. stock" subtitle={`${kalshi} vs. ${stock} · hourly, last 7 days`}>
      {children}
    </Card>
  );
}

// History points are estimated like the headline probability: the bid/ask midpoint,
// or the last trade when one side of the book is empty.
function KalshiHistoryCard({ children }: { children: ReactNode }) {
  return (
    <Card title="Kalshi implied probability" subtitle="Hourly, last 7 days · midpoint, or last trade when the book is one-sided">
      {children}
    </Card>
  );
}

// Completed sessions only: while the market is open, today's bar is still forming (see getStockOverview).
function StockHistoryCard({ stock, children }: { stock: string; children: ReactNode }) {
  return (
    <Card title={`${stock} daily close`} subtitle="Last ~3 months · completed sessions">
      {children}
    </Card>
  );
}

// ---- Sections ----

async function KalshiSummary({ data, ticker }: { data: KalshiResult; ticker: string }) {
  const k = await data;
  if (k.ok) return <KalshiPanel data={k.data} />;
  return (
    <Card title={<KalshiTitle ticker={ticker} />}>
      <Notice title="Kalshi data unavailable" message={k.error.message} />
    </Card>
  );
}

async function StockSummary({ data, symbol }: { data: StockResult; symbol: string }) {
  const s = await data;
  if (s.ok) return <StockPanel data={s.data} />;
  const missingKey = s.error.code === "missing_key";
  return (
    <Card title={<StockTitle symbol={symbol} />}>
      <Notice
        tone={missingKey ? "info" : "error"}
        title={missingKey ? "Stock data not set up" : "Stock data unavailable"}
        message={s.error.message}
      />
    </Card>
  );
}

async function Comparison({
  kalshiData,
  stockData,
  kalshi,
  stock,
}: {
  kalshiData: KalshiResult;
  stockData: StockResult;
  kalshi: string;
  stock: string;
}) {
  const [k, s] = await Promise.all([kalshiData, stockData]);
  const card = (content: ReactNode) => (
    <ComparisonCard kalshi={kalshi} stock={stock}>
      {content}
    </ComparisonCard>
  );

  if (!k.ok || !s.ok) {
    return card(<Notice tone="info" title="Comparison unavailable" message="The comparison needs data from both Kalshi and Twelve Data." />);
  }
  if (k.data.history === null) {
    return card(
      <Notice title="Kalshi history failed to load" message="Kalshi's price history couldn't be loaded, so there's nothing to compare yet. Please try again shortly." />,
    );
  }
  if (k.data.history.length === 0) {
    return card(<Notice tone="info" title="Comparison unavailable" message="Kalshi has no prices for this market in the last 7 days, so there's nothing to compare." />);
  }
  const aligned = alignSeries(
    k.data.history,
    s.data.intraday.map((b) => ({ t: b.t, value: b.close })),
  );
  if (aligned.length < 2) {
    return card(<Notice tone="info" title="Comparison unavailable" message="Kalshi and the stock have no prices at the same times yet, so there's nothing to compare." />);
  }
  return card(<ComparisonChart points={aligned} stockSymbol={s.data.quote.symbol} currency={s.data.quote.currency} />);
}

async function KalshiHistory({ data }: { data: KalshiResult }) {
  const k = await data;
  let content: ReactNode;
  if (!k.ok) {
    content = <Notice title="History unavailable" message="Kalshi market data couldn't be loaded, so there's no history to show." />;
  } else if (k.data.history === null) {
    content = <Notice title="History failed to load" message="Kalshi's price history couldn't be loaded. Please try again shortly." />;
  } else if (k.data.history.length <= 1) {
    content = <Notice tone="info" title="No history" message="This market has no recorded prices in the last 7 days." />;
  } else {
    content = <SingleSeriesChart points={k.data.history} color="kalshi" label="Implied probability" format="probability" cadence="hourly" />;
  }
  return <KalshiHistoryCard>{content}</KalshiHistoryCard>;
}

async function StockHistory({ data, stock }: { data: StockResult; stock: string }) {
  const s = await data;
  let content: ReactNode;
  if (!s.ok) {
    content =
      s.error.code === "missing_key" ? (
        <Notice tone="info" title="No history" message="Stock price history isn't available because this site has no market-data API key set up." />
      ) : (
        <Notice title="History unavailable" message="Stock data couldn't be loaded, so there's no price history to show." />
      );
  } else if (s.data.daily.length <= 1) {
    content = <Notice tone="info" title="No history" message={`Twelve Data has no daily price history for ${stock}.`} />;
  } else {
    content = (
      <SingleSeriesChart
        // Daily bars are stamped at 00:00 UTC, the previous evening in New York; move
        // each to its trading date's close so New York-time axes show the right day.
        points={s.data.daily.map((b) => ({ t: tradingDayClose(b.t), value: b.close }))}
        color="stock"
        label="Close"
        format="currency"
        currency={s.data.quote.currency}
        cadence="daily"
      />
    );
  }
  return <StockHistoryCard stock={stock}>{content}</StockHistoryCard>;
}

// A ticker that doesn't exist, or that the Twelve Data plan doesn't cover, isn't worth coming back to.
const UNUSABLE_TICKER = new Set(["not_found", "plan"]);

/**
 * Adds the analysis to this browser's recent analyses, named after its Kalshi market,
 * once the data has loaded. Temporary failures (timeouts, rate limits) still count.
 */
async function RememberRecent({
  kalshiData,
  stockData,
  kalshi,
  stock,
}: {
  kalshiData: KalshiResult;
  stockData: StockResult;
  kalshi: string;
  stock: string;
}) {
  const [k, s] = await Promise.all([kalshiData, stockData]);
  if ((!k.ok && UNUSABLE_TICKER.has(k.error.code)) || (!s.ok && UNUSABLE_TICKER.has(s.error.code))) return null;
  return <RememberAnalysis stock={stock} kalshi={kalshi} title={k.ok ? k.data.market.title : null} />;
}

async function SourcesNote({
  kalshiData,
  stockData,
  historyData,
}: {
  kalshiData: KalshiResult;
  stockData: StockResult;
  historyData: Promise<Result<ResearchHistory>>;
}) {
  const [k, s, h] = await Promise.all([kalshiData, stockData, historyData]);
  const fetchedAt = k.ok ? k.data.fetchedAt : s.ok ? s.data.fetchedAt : null;
  // Only when stored candles were used, so without the store the note reads as before.
  const stored = h.ok ? provenanceNote(h.data.provenance) : null;
  return (
    <p className="text-xs text-ink-muted">
      Sources: Kalshi public market data, Twelve Data.
      {fetchedAt !== null && ` Fetched ${formatDateTime(fetchedAt)}.`}
      {stored !== null && ` ${stored}`} All times are New York time. Data may be delayed.
    </p>
  );
}

// ---- Loading placeholders ----

const PULSE = "animate-pulse motion-reduce:animate-none";

/** A placeholder line of text or a value; a span so it can sit inside a card's subtitle. */
function Bar({ className }: { className: string }) {
  return <span aria-hidden className={`block rounded bg-surface-raised ${PULSE} ${className}`} />;
}

/** Mirrors the Kalshi and stock panels: name, headline figure, then a grid of stats. */
function PanelSkeleton({ title, label, stats }: { title: ReactNode; label: string; stats: number }) {
  return (
    <Card title={title} subtitle={<Bar className="mt-1.5 h-3 w-44" />}>
      <div role="status">
        <span className="sr-only">{label}…</span>
        <Bar className="h-5 w-full max-w-md" />
        <Bar className="mt-1.5 h-5 w-3/5 max-w-xs" />
        <Bar className="mt-2 h-4 w-2/5" />
        <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
          <div className="col-span-2 sm:col-span-3">
            <Bar className="h-3 w-28" />
            <Bar className="mt-2 h-8 w-32" />
            <Bar className="mt-2 h-3 w-40" />
          </div>
          {Array.from({ length: stats }, (_, i) => (
            <div key={i}>
              <Bar className="h-3 w-16" />
              <Bar className="mt-2 h-6 w-20" />
              <Bar className="mt-1.5 h-3 w-24" />
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

/** A chart-sized placeholder with faint gridlines and a visible label. */
function ChartSkeleton({ label, className }: { label: string; className: string }) {
  return (
    <div role="status" className={`relative overflow-hidden rounded-lg ${className}`}>
      <div
        aria-hidden
        className={`absolute inset-0 bg-[linear-gradient(to_bottom,var(--grid)_1px,transparent_1px)] bg-size-[100%_25%] ${PULSE}`}
      />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="rounded bg-surface px-2 text-xs text-ink-muted">{label}…</span>
      </span>
    </div>
  );
}

/** Mirrors ComparisonChart: legend and view toggle, chart, then the footnote. */
function ComparisonSkeleton() {
  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-4">
          <Bar className="h-4 w-44" />
          <Bar className="h-4 w-28" />
        </div>
        <Bar className="h-10 w-full sm:h-8 sm:w-52" />
      </div>
      <ChartSkeleton label="Loading 7-day comparison" className="h-72 sm:h-80" />
      <Bar className="mt-3 h-3 w-full max-w-xl" />
      <Bar className="mt-1.5 h-3 w-2/3 max-w-sm" />
    </div>
  );
}
