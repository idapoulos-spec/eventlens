import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AnalysisFlow, AnalysisResults } from "@/components/analysis/AnalysisFlow";
import { CopyLinkButton } from "@/components/analysis/CopyLinkButton";
import { MAY_DIFFER, REPRODUCED } from "@/components/analysis/reproducibility";
import { analysisHref, type Analysis } from "@/components/analysis/navigation";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { Dashboard } from "@/components/Dashboard";
import { Disclaimer } from "@/components/Disclaimer";
import { EventDashboard } from "@/components/event/EventDashboard";
import { KalshiDataUpdated } from "@/components/KalshiDataUpdated";
import { LogoMark } from "@/components/brand/LogoMark";
import { TickerForm, type PageView } from "@/components/TickerForm";
import { Notice } from "@/components/ui";
import { ANALYSIS_LIMIT_SUMMARY, checkAnalysisRateLimit } from "@/lib/analysis-rate-limit";
import { isAccessGateOn, requirePageSession } from "@/lib/auth/server";
import { nextExamples } from "@/lib/expected/examples";
import { supportedEvent } from "@/lib/expected/series";
import { parseResearchLink, type ResearchView } from "@/lib/history/window";
import { formatDateTime, formatWait } from "@/lib/format";
import { validateKalshiTicker, validateStockTicker } from "@/lib/validation";

// Cap on how long Vercel lets this page's server function run. Worst cases, with every request
// taking its whole timeout (6 s upstream, 2.5 s for a data store read):
// - Without the store, about 21 s: the market lookup (6 s) says how far back the stock's bars and
//   the longer windows' history reach; the stock's history and then Research's benchmark follow
//   (12 s), and the longer windows' Kalshi history, streamed after the first render, gives up at 15 s.
// - With it, about 32 s, for a market settled before Kalshi's archive cutoff: the market lookup
//   (the live 404, the stored row, then the archive: 14.5 s) sets Research's window; the stock's
//   history waits for it (stored bars, then requests: 8.5 s), and the benchmark for the stock
//   (the same again: 8.5 s). The longer windows' history gives up 15 s after the lookup (29.5 s).
// - For a whole event, about 29 s: the event (6 s) and, once archived, its outcome list from the
//   archive (6 s) set the window; the stock and benchmark follow as above (17 s). The outcomes'
//   history (stored 2.5 s, then live up to 10 s) runs alongside, and the longer windows' gives up
//   15 s after the lookup (27 s).
export const maxDuration = 40;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The analysis the URL asks for: each ticker as given, and validated. */
function readQuery(params: Awaited<PageProps<"/">["searchParams"]>) {
  const rawStock = first(params.stock);
  const rawKalshi = first(params.kalshi);
  // Optional: where Research opens (every setting, as Research keeps them in the URL) and its as-of time.
  const { view, asOf } = parseResearchLink((name) => first(params[name]), Date.now());
  return {
    rawStock,
    rawKalshi,
    hasQuery: rawStock !== undefined || rawKalshi !== undefined,
    stock: validateStockTicker(rawStock),
    kalshi: validateKalshiTicker(rawKalshi),
    view,
    asOfError: asOf.ok ? null : asOf.error.message,
  };
}

// A shared link's tab title and preview name the analysis. Only the URL is read: no market data is fetched.
export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  const { stock, kalshi } = readQuery(await searchParams);
  if (!stock.ok || !kalshi.ok) return {};
  return {
    title: `${stock.value} vs. ${kalshi.value} · EventLens`,
    description: supportedEvent(kalshi.value)
      ? `The expected outcome of Kalshi event ${kalshi.value} compared with ${stock.value} stock on EventLens.`
      : `Kalshi market ${kalshi.value} compared with ${stock.value} stock on EventLens.`,
  };
}

export default async function Home({ searchParams }: PageProps<"/">) {
  await requirePageSession();
  const { rawStock, rawKalshi, hasQuery, stock, kalshi, view: researchView, asOfError } = readQuery(await searchParams);
  // Only valid analyses reach the upstream APIs, so only they count against the limit.
  const valid = stock.ok && kalshi.ok && asOfError === null;
  const rateLimit = valid ? await checkAnalysisRateLimit() : { ok: true as const };
  const analysis = valid && rateLimit.ok ? { stock: stock.value, kalshi: kalshi.value } : null;
  const view: PageView = !hasQuery ? "start" : analysis ? "analysis" : "notice";

  return (
    <AnalysisFlow>
      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:py-10">
        <header className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
              <LogoMark decorative />
              EventLens
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Compare Kalshi prediction-market probabilities with stock-market data.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
            <Link href={analysis ? `/scan?${new URLSearchParams({ stock: analysis.stock })}` : "/scan"} className="text-sm text-ink-secondary hover:text-ink">
              Scan many events
            </Link>
            <Link href="/studies" className="text-sm text-ink-secondary hover:text-ink">
              Saved studies
            </Link>
            {isAccessGateOn() && <SignOutButton />}
          </div>
        </header>

        <div className="mb-5 rounded-xl border border-border bg-surface p-4 sm:mb-6 sm:p-5">
          <TickerForm
            initialStock={stock.ok ? stock.value : (rawStock ?? "")}
            initialKalshi={kalshi.ok ? kalshi.value : (rawKalshi ?? "")}
            view={view}
            // Looked up only where the examples show (not under an analysis), and streamed in: the page never waits for Kalshi.
            examples={view === "analysis" ? undefined : nextExamples()}
          />
        </div>

        <AnalysisResults label={analysis ? `Analysis of ${analysis.stock} vs. ${analysis.kalshi}` : undefined}>
          {!hasQuery ? (
            <EmptyState />
          ) : !stock.ok || !kalshi.ok || asOfError !== null ? (
            <Notice title="Invalid input" message={!stock.ok ? stock.message : !kalshi.ok ? kalshi.message : (asOfError ?? "")} />
          ) : !rateLimit.ok ? (
            <Notice
              tone="info"
              title="Too many analyses"
              message={`To protect the shared market-data quota, each visitor can run ${ANALYSIS_LIMIT_SUMMARY}. Try again in ${formatWait(rateLimit.retryAfterSec)}.`}
            />
          ) : (
            // The key remounts the analysis for each new one, so it fades in and every section shows its loading state again.
            <div
              // A different as-of time is a different analysis too.
              key={researchView.asOf == null ? `${stock.value}|${kalshi.value}` : `${stock.value}|${kalshi.value}|${researchView.asOf}`}
              className="transition duration-300 ease-out starting:opacity-0 motion-safe:starting:translate-y-2"
            >
              <ResultsBar stock={stock.value} kalshi={kalshi.value} view={researchView} />
              {supportedEvent(kalshi.value) ? (
                <EventDashboard stock={stock.value} kalshi={kalshi.value} view={researchView} />
              ) : (
                <Dashboard stock={stock.value} kalshi={kalshi.value} view={researchView} />
              )}
            </div>
          )}
        </AnalysisResults>

        <footer className="mt-10 border-t border-border pt-4">
          <Disclaimer />
          {/* Streamed in: the page never waits for the data store. */}
          <Suspense fallback={null}>
            <KalshiDataUpdated />
          </Suspense>
        </footer>
      </div>
    </AnalysisFlow>
  );
}

/**
 * Names the analysis on screen (where phones scroll to after Analyze) and offers its link to share,
 * with every setting Research keeps in the URL; for a frozen link, says so and what it reproduces.
 */
function ResultsBar({ stock, kalshi, view }: Analysis & { view: ResearchView }) {
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-xs text-ink-muted">
          <span className="font-mono text-ink-secondary">{stock}</span> vs.{" "}
          <span className="font-mono text-ink-secondary">{kalshi}</span>
        </p>
        <CopyLinkButton href={analysisHref({ stock, kalshi }, view)} current />
      </div>
      {view.asOf != null && <FrozenNote asOf={view.asOf} />}
    </>
  );
}

function FrozenNote({ asOf }: { asOf: number }) {
  return (
    <div className="mb-4 rounded-lg border border-border bg-surface p-3 text-xs text-ink-secondary">
      <p>
        <span className="font-medium text-ink">Frozen as of {formatDateTime(asOf, { withYear: true })}.</span> Research ends there,
        so this link gives the same numbers later; the Kalshi market and stock panels above it still show the latest data.
      </p>
      <details className="mt-1.5">
        <summary className="cursor-pointer text-ink-muted hover:text-ink-secondary">What a frozen link reproduces, and what can still change</summary>
        <p className="mt-2 font-medium text-ink-secondary">The same every time, given the same data:</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {REPRODUCED.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p className="mt-2 font-medium text-ink-secondary">What can still change:</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {MAY_DIFFER.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

const FEATURES = [
  {
    dot: "bg-series-kalshi",
    title: "Kalshi market",
    text: "The chance, bid and ask, 1h and 24h change, and an uncertainty score. A Fed decision, CPI, or jobs event is read as one expected value across every outcome.",
  },
  {
    dot: "bg-series-stock",
    title: "Stock",
    text: "Price, daily change, volume (compared with average after the close), and 30-day realized volatility.",
  },
  {
    dot: "bg-linear-to-r from-series-kalshi from-50% to-series-stock to-50%",
    title: "Charts",
    text: "Kalshi’s chance against the stock’s return, hour by hour over the last 7 days, plus the chance’s history and about 3 months of daily closes.",
  },
  {
    dot: "bg-series-correlation",
    title: "Research",
    text: "Whether Kalshi’s moves line up with the stock’s, from 7 days to a market’s whole life: lead-lag, rolling correlation, and an event study, with significance tests built for this data.",
  },
  {
    dot: "bg-ink-muted",
    title: "The bottom line",
    text: "A short answer in everyday words, with an evidence rating from Not enough data to Strong. Fed decisions also get an experimental signal and its track record.",
  },
  {
    dot: "bg-ink-muted",
    title: "Scan",
    text: "One stock against many Kalshi events at once, corrected for testing many things at once, as leads to look into.",
  },
];

function EmptyState() {
  return (
    <section className="rounded-xl border border-dashed border-border px-5 py-7 sm:px-8 sm:py-9">
      <h2 className="text-sm font-semibold text-ink">Pick a stock and a Kalshi market to compare</h2>
      <p className="mt-1.5 max-w-2xl text-sm text-ink">
        EventLens checks whether stock prices moved with the chances on Kalshi, a US exchange where people trade on the outcome
        of real-world events such as Fed decisions.
      </p>
      <p className="mt-1.5 max-w-2xl text-sm text-ink-secondary">
        Market tickers appear in Kalshi market URLs and look like{" "}
        <span className="font-mono break-all text-ink">KXFEDDECISION-26OCT-H25</span>. A Fed decision event ticker, such as{" "}
        <span className="font-mono break-all text-ink">KXFEDDECISION-26OCT</span>, analyzes the whole meeting at once: the
        expected rate change across every outcome. A monthly CPI event ticker, such as{" "}
        <span className="font-mono break-all text-ink">KXCPI-26DEC</span>, gives the expected CPI change, and a monthly jobs event ticker, such as{" "}
        <span className="font-mono break-all text-ink">KXPAYROLLS-26DEC</span>, the expected jobs number. Other event and series tickers aren’t supported.
      </p>
      <ul className="mt-6 grid gap-5 sm:grid-cols-3 sm:gap-6">
        {FEATURES.map((f) => (
          <li key={f.title}>
            <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-ink-muted">
              <span aria-hidden className={`h-2 w-2 rounded-full ${f.dot}`} />
              {f.title}
            </p>
            <p className="mt-1.5 text-sm text-ink-secondary">{f.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
