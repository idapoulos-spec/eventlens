"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  correlationStats,
  type ChangePoint,
  type CorrelationStats,
  type EventStudy,
  type KalshiVariable,
  type MarketAdjustment,
  type MarketModel,
  type Resolution,
} from "@/lib/analytics";
import { formatSigned } from "@/lib/format";
import { validateSearchQuery } from "@/lib/search/api";
import { validateStockTicker } from "@/lib/validation";
import { formatLag, type LagUnit } from "../charts/LeadLagChart";
import { DemoBenchmarkField } from "../demo/DemoBenchmarkField";
import { useDemo } from "../demo/DemoContext";
import { StockSearch } from "../search/StockSearch";
import { cachedStockResults, unlistedTickerMatch } from "../search/StockSearchFetch";
import { Card, Notice, Stat } from "../ui";
import { Caption, Flag, fmtR, plural, Table } from "./parts";
import { missingPaths } from "./quiet";
import { formatCi, formatP, methodText, RoleBadge, unavailableText } from "./stats";
import type { Benchmark, BenchmarkChoice } from "./useBenchmark";
import { Term } from "../plain/Term";

// From market-model.test.ts ("simulations: false positives for the primary test and the regression").
export const NEWEY_WEST_NOTE =
  "in 400 simulated data sets of 21 hourly sessions (about 30 days) with no relationship, where the stock was more volatile in the hours Kalshi moved, it came out below 0.05 in 8.0% of them, against 4.5% for this bootstrap.";

export const verdictText = (p: number) => (p < 0.05 ? "distinguishable" : "not distinguishable");

/** At or above this R², the benchmark explains nearly all of the stock's moves. */
export const NEAR_DUPLICATE_R2 = 0.95;

export const intervalNoun = (resolution: Resolution): [string, string] =>
  resolution === "hourly" ? ["hourly interval", "hourly intervals"] : ["daily interval", "daily intervals"];

/**
 * Where the market model comes from: the 90 days the page loads with, for windows up to 90 days
 * (so it may reach beyond the window), or a longer window itself.
 */
export type ModelSample = { kind: "loaded"; days: number } | { kind: "window"; label: string };

/** e.g. "the full 90 days (n = 412 hourly intervals)", or "the whole 1Y window (n = …)". */
export function modelSample(model: MarketModel, resolution: Resolution, sample: ModelSample): string {
  const where = sample.kind === "loaded" ? "the full 90 days" : `the whole ${sample.label} window`;
  return `${where} (n = ${plural(model.n, intervalNoun(resolution))})`;
}

/** Alpha per interval in percent; hourly alphas are tiny, so they get more decimals. */
export const formatAlpha = (alpha: number) => formatSigned(alpha * 100, Math.abs(alpha * 100) >= 0.01 ? 3 : 4, "%");

const pairs = (changes: ChangePoint[]) => changes.map((c) => ({ x: c.kalshiChange, y: c.logReturn }));
const lastValue = (mean: number[] | null | undefined) => formatSigned(mean?.at(-1) ?? null, 2, "%");

interface Props {
  stockSymbol: string;
  benchmark: Benchmark;
  /** The benchmark is the stock itself. */
  isSelf: boolean;
  market: MarketAdjustment | null;
  /** Raw results, to compare with. */
  raw: { same: CorrelationStats; study: EventStudy };
  resolution: Resolution;
  /** Where the market model comes from. */
  sample: ModelSample;
  unit: LagUnit;
  /** e.g. "Same-hour". */
  same: string;
  /** Singular and plural names of one interval, e.g. ["hour", "hours"]. */
  noun: [string, string];
  variable: KalshiVariable;
}

/**
 * The benchmark, the market model behind the market-adjusted views, a comparison of raw,
 * beta-adjusted, and simple excess returns, and a regression of the stock on the benchmark
 * and Kalshi together.
 */
export function MarketAdjustmentCard({ stockSymbol, benchmark, isSelf, market, raw, resolution, sample, unit, same, noun, variable }: Props) {
  const demo = useDemo();
  const changes = variable.kind === "probability" ? "Kalshi changes" : "ΔE";
  const bench = benchmark.active.symbol;
  const model = market?.model ?? null;
  const flags: string[] = [];
  if (isSelf) {
    flags.push(`${stockSymbol} is the benchmark itself, so its market-adjusted return is always zero. Pick a different benchmark.`);
  }
  if (model && model.r2 >= NEAR_DUPLICATE_R2) {
    flags.push(`${bench} explains almost all of ${stockSymbol}’s moves (R² = ${model.r2.toFixed(2)}): what’s left after adjusting is mostly noise`);
  }
  if (model?.flag === "small") flags.push(`Beta rests on only ${model.n} intervals, so it’s imprecise`);
  const overlap = market?.kalshiVsBenchmark;
  if (overlap && overlap.test.p !== null && overlap.test.p < 0.05) {
    flags.push(
      `${changes} moved with ${bench}’s returns (r = ${fmtR(overlap.r)}, p = ${formatP(overlap.test.p)}, n = ${overlap.n}; uncorrected): adjusting for ${bench} removes part of what this ${variable.kind === "probability" ? "market" : "event"} tracks`,
    );
  }

  return (
    <Card title="Market adjustment" subtitle={`${stockSymbol}’s return net of what a benchmark explains, so market-wide moves don’t pass for a link with Kalshi`}>
      {demo ? <DemoBenchmarkField benchmark={benchmark} demo={demo} /> : <BenchmarkField benchmark={benchmark} stockSymbol={stockSymbol} />}

      {flags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {flags.map((f) => (
            <Flag key={f}>{f}</Flag>
          ))}
        </div>
      )}

      {market && !model && (
        <div className="mt-4">
          <Notice
            tone="info"
            title="Not enough data to estimate beta"
            message={`Fewer than 10 ${intervalNoun(resolution)[1]} in ${sample.kind === "loaded" ? "the last 90 days" : "this window"} have prices for both ${stockSymbol} and ${bench}.`}
          />
        </div>
      )}

      {market && model && (
        <>
          <ModelStats model={model} stockSymbol={stockSymbol} bench={bench} resolution={resolution} sample={sample} noun={noun} />
          <Comparison market={market} raw={raw} stockSymbol={stockSymbol} bench={bench} resolution={resolution} sample={sample} unit={unit} same={same} changes={changes} missing={missingPaths(variable, resolution)} />
          <KalshiRegressionNote market={market} stockSymbol={stockSymbol} bench={bench} resolution={resolution} sample={sample} noun={noun} variable={variable} />
        </>
      )}

      <p className="mt-4 text-xs text-ink-muted">
        If this market’s event moves the whole market (an index level, the Fed, a recession), adjusting for {bench} also
        removes the part of the move {stockSymbol} shares with the market, which may be the very effect being studied: what’s
        left is how {stockSymbol} moved differently from {bench}. A benchmark that holds {stockSymbol} (as broad and sector ETFs
        often do) also absorbs part of its own move.{resolution === "hourly" && " Hourly beta uses trading hours only; daily beta includes overnight moves."}{" "}
        {variable.text.sign} Trying several windows, resolutions, or benchmarks raises the chance
        that one result looks significant by luck.
      </p>
    </Card>
  );
}

/** StockSearch, as on the form, picking the benchmark: a picked result applies at once, typed text with Enter or Apply. */
function BenchmarkField({ benchmark, stockSymbol }: { benchmark: Benchmark; stockSymbol: string }) {
  const labelId = useId();
  const [text, setText] = useState(benchmark.active.symbol);
  const [error, setError] = useState<string | null>(null);
  const { active, status, series } = benchmark;

  function apply(choice: BenchmarkChoice) {
    setError(null);
    benchmark.choose(choice, { skipLoad: choice.symbol === stockSymbol });
  }

  // Checked like the form's stock field, so a company name never spends credits on an error.
  function applyText() {
    const ticker = validateStockTicker(text);
    if (!ticker.ok) {
      return setError(text.trim() ? "Pick a stock or ETF from the list, or enter a ticker such as QQQ." : ticker.message);
    }
    const match = unlistedTickerMatch(text);
    if (match) {
      return setError(`No US stock or ETF has the ticker ${ticker.value}. Pick one from the list, such as ${match.symbol} (${match.name}).`);
    }
    const query = validateSearchQuery(text);
    const known = query.ok ? cachedStockResults(query.value)?.find((r) => r.symbol === ticker.value) : undefined;
    apply({ symbol: ticker.value, name: known?.name ?? null });
  }

  // StockSearch leaves Enter alone when nothing is highlighted; there's no form to submit, so apply the text.
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Enter" || e.defaultPrevented || e.nativeEvent.isComposing || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    applyText();
  }

  let state: ReactNode;
  if (status.state === "loading") {
    state =
      status.retryAt === undefined ? (
        <>Loading {status.choice.symbol}…</>
      ) : (
        <>
          {status.choice.symbol} didn’t load. Trying again at {new Date(status.retryAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" })}…
        </>
      );
  } else if (status.state === "error") {
    state = (
      <span className="text-down">
        Couldn’t load {status.choice.symbol}: {status.message}
        {series && status.choice.symbol !== active.symbol && ` Still using ${active.symbol}.`}{" "}
        <button type="button" onClick={() => apply(status.choice)} className="underline hover:text-ink">
          Try again
        </button>
      </span>
    );
  } else {
    state = (
      <>
        Using <span className="font-mono text-ink">{active.symbol}</span>
        {active.name && ` · ${active.name}`}
      </>
    );
  }

  return (
    <div role="group" aria-labelledby={labelId} className="max-w-md">
      <span id={labelId} className="mb-1.5 block text-xs font-medium text-ink-secondary">
        Benchmark
      </span>
      {/* StockSearch's own "Stock or ETF" label stays for screen readers; "Benchmark" names the group on screen. */}
      <div className="flex items-start gap-2" onKeyDown={onKeyDown}>
        <div className="min-w-0 flex-1 [&_label]:sr-only">
          <StockSearch
            value={text}
            onSelect={(ticker, result) => {
              setText(ticker);
              setError(null);
              if (result) apply({ symbol: result.symbol, name: result.name });
            }}
            invalid={error !== null}
          />
        </div>
        <button
          type="button"
          onClick={applyText}
          className="h-11 rounded-lg border border-border px-4 text-sm font-medium text-ink-secondary transition hover:bg-surface-raised hover:text-ink sm:h-10"
        >
          Apply
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-xs text-down">
          {error}
        </p>
      ) : (
        <p role="status" className="mt-1.5 text-xs text-ink-secondary">
          {state}
        </p>
      )}
    </div>
  );
}

function ModelStats({
  model,
  stockSymbol,
  bench,
  resolution,
  sample,
  noun,
}: {
  model: MarketModel;
  stockSymbol: string;
  bench: string;
  resolution: Resolution;
  sample: ModelSample;
  noun: [string, string];
}) {
  return (
    <div className="mt-5">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        <Stat
          label="Beta"
          value={model.beta.toFixed(2)}
          detail={model.betaCi ? `95% CI ${model.betaCi[0].toFixed(2)} to ${model.betaCi[1].toFixed(2)}` : undefined}
        />
        <Stat label="R²" value={model.r2.toFixed(2)} detail={`of ${stockSymbol}’s moves explained`} />
        {/* An intercept, not a claim about beating the market: the glossary says so. */}
        <Stat label={<Term id="alpha">Intercept (alpha)</Term>} value={formatAlpha(model.alpha)} detail={`per ${noun[0]}`} />
        <Stat label="n" value={model.n.toLocaleString("en-US")} detail={`${intervalNoun(resolution)[1]}, ${sample.kind === "loaded" ? "90 days" : sample.label}`} />
      </dl>
      <p className="mt-3 text-xs text-ink-secondary">
        <span className="font-medium text-ink">
          <Term id="beta">Beta</Term> and alpha are estimated from {sample.kind === "loaded" ? "the full 90 days" : `the whole ${sample.label} window`}
        </span>
        {sample.kind === "loaded" && sample.days < 90 && <>, not only the selected {sample.days}-day window</>}: {plural(model.n, intervalNoun(resolution))}{" "}
        where both {stockSymbol} and {bench} have prices (Kalshi isn’t needed). Market-adjusted return = {stockSymbol}’s return − (alpha +
        beta × {bench}’s return), all log returns over the same interval.
        {sample.kind === "window" && " Over a window this long, beta is assumed not to change; if the stock’s link to the market shifted, the adjustment is only approximate."}
      </p>
    </div>
  );
}

function Comparison({
  market,
  raw,
  stockSymbol,
  bench,
  resolution,
  sample,
  unit,
  same,
  changes,
  missing,
}: {
  market: MarketAdjustment;
  raw: Props["raw"];
  stockSymbol: string;
  bench: string;
  resolution: Resolution;
  sample: ModelSample;
  unit: LagUnit;
  same: string;
  /** "Kalshi changes" or "ΔE". */
  changes: string;
  /** Why the event study's beta-adjusted paths are missing, when they are. */
  missing: string;
}) {
  const abnormal = correlationStats(pairs(market.abnormal ?? []));
  const excess = correlationStats(pairs(market.excess));
  const end = formatLag(raw.study.offsets.at(-1)!, unit);
  const row = (label: string, stats: CorrelationStats, study: EventStudy | null) => [
    label,
    fmtR(stats.r),
    String(stats.n),
    lastValue(study?.rises.mean),
    lastValue(study?.falls.mean),
    lastValue(study?.baseline.mean),
  ];
  const { eventModel } = market;
  return (
    <div className="mt-5 text-xs">
      <p className="mb-2 text-sm font-medium text-ink">Raw vs. adjusted, this window</p>
      <Table
        head={["Returns", `${same} r`, "n", `After rises, ${end}`, `After falls, ${end}`, `Baseline, ${end}`]}
        rows={[
          row("Raw", raw.same, raw.study),
          row("Beta-adjusted", abnormal, market.studies.abnormal),
          row(`Simple excess (${stockSymbol} − ${bench})`, excess, market.studies.excess),
        ]}
      />
      <p className="mt-2 text-ink-muted">
        r: correlation of {changes} with each kind of return. The last three columns are the event study’s average
        path by {end}. Simple excess subtracts {bench}’s return one for one (beta 1, no alpha).{" "}
        {eventModel
          ? `The event study’s beta-adjusted paths use a separate beta, ${eventModel.beta.toFixed(2)}, also from ${modelSample(eventModel, resolution, sample)} but leaving out every jump window, so the jumps don’t shape it.`
          : missing}
        {market.missingBenchmark > 0 &&
          ` ${plural(market.missingBenchmark, ["interval has", "intervals have"])} no ${bench} price at both ends and ${market.missingBenchmark === 1 ? "is" : "are"} left out of the adjusted rows.`}
      </p>
    </div>
  );
}

function KalshiRegressionNote({
  market,
  stockSymbol,
  bench,
  resolution,
  sample,
  noun,
  variable,
}: {
  market: MarketAdjustment;
  stockSymbol: string;
  bench: string;
  resolution: Resolution;
  sample: ModelSample;
  noun: [string, string];
  variable: KalshiVariable;
}) {
  const fit = market.kalshi;
  let lead: ReactNode;
  let caveats: ReactNode = null;
  if (fit === null) {
    lead = "Not enough intervals with Kalshi movement to fit the regression (at least 10 intervals with some Kalshi movement are needed).";
  } else {
    const pct = (v: number) => formatSigned(v, 3, "%");
    const { test, neweyWest } = fit;
    lead = (
      <>
        With {bench}’s return held fixed, {variable.text.perUnit} went with a{" "}
        <span className="font-semibold text-ink">{pct(fit.coef)}</span> {stockSymbol} return in the same {noun[0]}
        {test.ci && ` (95% CI ${formatCi(test.ci, pct)})`}.{" "}
        {test.p !== null ? `p = ${formatP(test.p)}: ${verdictText(test.p)} from zero at the 5% level.` : unavailableText(test)}
      </>
    );
    caveats = (
      <>
        A cross-check of the primary test (which uses beta from {sample.kind === "loaded" ? "the full 90 days" : `the whole ${sample.label} window`}), not a separate finding, so it isn’t
        corrected. Regression of {stockSymbol}’s return on {bench}’s return and {variable.kind === "probability" ? "the Kalshi change" : "ΔE"} over this window’s{" "}
        {plural(fit.n, ["interval", "intervals"])} ({variable.text.subject} moved in {fit.kalshiMoves}); {bench}’s coefficient here is{" "}
        {fit.marketCoef.toFixed(2)}. {methodText(test)} The statistic is the coefficient’s t with Newey–West errors (
        {plural(fit.lags, ["lag", "lags"])}; no lag reaches across {resolution === "hourly" ? "a night or weekend" : "a missing session"})
        and HC3’s correction for {noun[1]} without a Kalshi move, which let a few large moves carry the estimate.{" "}
        {test.p !== null && neweyWest.p !== null && !fit.fewKalshiMoves && (
          <>
            For comparison, the same t read from a t distribution gives p = {formatP(neweyWest.p)}, a large-sample approximation
            that can reject too often: {NEWEY_WEST_NOTE}{" "}
          </>
        )}
        This describes how the two moved together, not cause and effect.
      </>
    );
  }
  return (
    <div className="mt-5">
      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
        Kalshi, with the market held fixed <RoleBadge role="exploratory" />
      </p>
      <Caption lead={lead} caveats={caveats} />
    </div>
  );
}
