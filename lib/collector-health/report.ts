// The health check's report: log lines, and Markdown for the run's summary and the "Collector stale"
// issue. The repo is public, so all of it is: tickers, counts, run ids, and times only, never
// prices, rows, URLs, hosts, or a driver's error message. Pure.

import { formatDateTime } from "@/lib/format";
import type { Assessment, ItemAssessment, RunInfo } from "./check";
import { HOUR_MS } from "./window";

export type CheckResult =
  | { status: "fresh" | "stale"; assessment: Assessment }
  | { status: "unknown"; checkedAt: number; windowMs: number; problem: string };

export interface Report {
  status: CheckResult["status"];
  /** One line: the verdict, when it was checked, and the window. */
  headline: string;
  /** One line each: the runs, then every watched item. */
  items: string[];
  markdown: string;
}

/** How many tickers an item's line names before "and N more". */
export const LISTED_TICKERS = 10;

const when = (ms: number) => formatDateTime(ms, { withYear: true });

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "45 min ago", "44 h ago", "4 days ago". */
export function ago(ms: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - ms) / 60_000));
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 72 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}

const hours = (windowMs: number) => `${Number((windowMs / HOUR_MS).toFixed(2))} h`;

/**
 * A run's error column is fixed wording by design (db/migrations/0001_init.sql), but it's checked
 * again here since the report is public: anything that could be a URL, a login, or a long message is withheld.
 */
export function safeRunError(error: string | null): string | null {
  if (error === null || error.trim() === "") return null;
  return error.length > 200 || /:\/\/|@|password|postgres(ql)?:/i.test(error) ? "(details withheld)" : error;
}

function runLines(assessment: Assessment): string[] {
  const { lastOk, latest } = assessment.runs;
  const now = assessment.checkedAt;
  const lines = [
    lastOk?.finishedAt != null
      ? `${assessment.runCurrent ? "✓" : "✗"} Last successful run: #${lastOk.id}, finished ${when(lastOk.finishedAt)} (${ago(lastOk.finishedAt, now)}).`
      : "✗ No successful run on record.",
  ];
  if (latest && latest.id !== lastOk?.id) lines.push(`· Latest run: ${describeRun(latest, now)}`);
  return lines;
}

function describeRun(run: RunInfo, now: number): string {
  if (run.status === "running") return `#${run.id}, running since ${when(run.startedAt)} (${ago(run.startedAt, now)}).`;
  const error = safeRunError(run.error);
  const finished = run.finishedAt === null ? "" : `, finished ${when(run.finishedAt)} (${ago(run.finishedAt, now)})`;
  return `#${run.id}, ${run.status}${finished}${error ? `: ${error}` : ""}.`;
}

const label = (item: ItemAssessment) => (item.kind === "kalshi_series" ? item.key : `${item.kind === "kalshi_event" ? "event" : "market"} ${item.key}`);

function listed(tickers: string[]): string {
  const shown = tickers.slice(0, LISTED_TICKERS).join(", ");
  return tickers.length > LISTED_TICKERS ? `${shown}, and ${tickers.length - LISTED_TICKERS} more` : shown;
}

function itemLine(item: ItemAssessment): string {
  switch (item.state) {
    case "behind":
      return `✗ ${label(item)}: ${item.behind.length} of ${plural(item.due, "due market")} behind: ${listed(item.behind)}.`;
    case "current":
      return `✓ ${label(item)}: ${plural(item.due, "due market")} current.`;
    case "nothing open":
      return `✓ ${label(item)}: nothing open (${plural(item.markets, "market")} stored).`;
    case "no markets":
      return `✗ ${label(item)}: no markets stored, though it was added ${when(item.addedAt)}.`;
    case "new":
      return `· ${label(item)}: added ${when(item.addedAt)}, not collected yet.`;
  }
}

const FOOTER =
  "A due market is one that's open, or closed within the window, so its stored candles should reach the window's start. " +
  'See the Collect Kalshi workflow\'s recent runs in Actions, and "Collector health" in db/README.md.';
const UNKNOWN_FOOTER = 'See this Collector health run\'s log in Actions, and "Collector health" in db/README.md.';

export function buildReport(result: CheckResult): Report {
  const checkedAt = result.status === "unknown" ? result.checkedAt : result.assessment.checkedAt;
  const windowMs = result.status === "unknown" ? result.windowMs : result.assessment.windowMs;
  const verdict = { fresh: "Collector current.", stale: "Collector stale.", unknown: "Couldn't check the collector." }[result.status];
  const headline = `${verdict} Checked ${when(checkedAt)}; window ${hours(windowMs)}.`;

  let items: string[];
  if (result.status === "unknown") {
    items = [`✗ ${result.problem}`];
  } else {
    const watched = result.assessment.items;
    items = [...runLines(result.assessment), ...(watched.length ? watched.map(itemLine) : ["· No Kalshi item is active on the watchlist."])];
  }
  const footer = result.status === "unknown" ? UNKNOWN_FOOTER : FOOTER;
  const markdown = [`**${headline}**`, "", ...items.map((i) => `- ${i}`), "", footer].join("\n");
  return { status: result.status, headline, items, markdown };
}
