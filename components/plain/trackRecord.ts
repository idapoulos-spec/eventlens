// The experimental signal's track record in words, for the signal panel and its report: the
// verdict of the one real run (lib/track-record/results-v1.json, scored as
// docs/prereg/signal-track-record.md fixed before the run), how many signals it was based on, and
// what the replay was. It never changes the signal's label, level, or reason: whatever the verdict,
// the signal stays capped at the card's rating and labeled experimental.

import { SCORING, type HorizonScore, type Verdict } from "@/lib/analytics/track-record-stats";
import { DISPLAY_TIME_ZONE } from "@/lib/format";
import frozen from "@/lib/track-record/results-v1.json";
import type { TrackRecordResults } from "@/lib/track-record/results";

export const TRACK_RECORD_RESULTS = frozen as unknown as TrackRecordResults;

export const TRACK_RECORD_TITLE = "Track record";

/** In its place on the demo's pages (app/demo): the replay ran on real market data, so it says nothing about made-up numbers. */
export const DEMO_TRACK_RECORD: TrackRecordText = {
  title: TRACK_RECORD_TITLE,
  verdict: "Not shown in the demo",
  lines: ["The real track record comes from a one-time replay on real market data, not these made-up numbers."],
};

export const VERDICT_TEXT: Record<Verdict, string> = {
  not_enough: "Not enough history yet",
  no_evidence: "No evidence it works",
  some_evidence: "Some evidence",
  holds_up: "Holds up so far",
};

/**
 * How often "Some evidence" came up in the null simulations at the minimum sample when the signal had
 * no edge: 5.7% (114 of 2,000), rounded (docs/prereg/signal-track-record-results.md, 2026-12-01).
 */
export const SOME_EVIDENCE_FALSE_PCT = 6;

export interface TrackRecordText {
  title: string;
  /** The verdict as written. */
  verdict: string;
  /** What it rests on, what the replay was, and what it means, one sentence or two each. */
  lines: string[];
}

const MONTH_YEAR = new Intl.DateTimeFormat("en-US", { timeZone: DISPLAY_TIME_ZONE, month: "short", year: "numeric" });
const pct = (v: number) => `${Math.round(100 * v)}%`;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const days = (h: number) => plural(h, "trading day", "trading days");
/** "QQQ, TLT, and NVDA". */
const list = (items: string[]) => (items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`);

/** One horizon's hit rate next to the random lean's, with its 95% range. */
function hitLine(h: HorizonScore): string {
  const range = h.hitRateCi ? ` (95% range ${pct(h.hitRateCi[0])}–${pct(h.hitRateCi[1])})` : "";
  return `After ${days(h.horizon)}, it was right ${pct(h.hitRate)} of the time${range}. A random lean with the same mix was right ${pct(h.chance!)}.`;
}

/** The track record as the panel and the report say it. */
export function trackRecordText(r: TrackRecordResults = TRACK_RECORD_RESULTS): TrackRecordText {
  const s = r.score;
  const counts = `${plural(s.onsets, "signal", "signals")} from ${plural(s.onsetHours, "separate market move", "separate market moves")}.`;
  const scope = `A one-time replay of ${r.scope.events.length} past Fed decisions, ${MONTH_YEAR.format(Date.parse(r.scope.from))} to ${MONTH_YEAR.format(Date.parse(r.scope.to))}, with ${list(r.scope.stocks)} against ${r.scope.benchmark}.`;
  const how = "It used only data known at each moment. It isn’t about the pair on this page.";
  const lines = [counts];
  if (s.verdict === "not_enough") {
    if (s.onsets === 0) lines.push("The signal never leaned in the replay.");
    else lines.push(...s.horizons.map((h) => `After ${days(h.horizon)}, ${h.hits} of ${h.n} were right.`));
    lines.push(
      `To judge it needs at least ${SCORING.minOnsets} signals from ${SCORING.minOnsetHours} separate moves in ${SCORING.minMeetings} meetings, with ${SCORING.minEachWay} leaning each way.`,
    );
  } else {
    lines.push(...s.horizons.map(hitLine));
    if (s.verdict === "no_evidence") lines.push("That’s no better than chance.");
    if (s.verdict === "some_evidence") {
      lines.push("It beat chance, but not after allowing for checking two time spans.");
      lines.push(`At small samples, this label can appear about ${SOME_EVIDENCE_FALSE_PCT}% of the time even when the signal has no real edge.`);
    }
    if (s.verdict === "holds_up") lines.push("It beat chance even after allowing for checking two time spans, and its leans beat the benchmark on average.");
    for (const h of s.worseAt) lines.push(`It was wrong more often than chance after ${days(h)}.`);
  }
  lines.push(scope, how, "This doesn’t make the signal above more certain.");
  return { title: TRACK_RECORD_TITLE, verdict: VERDICT_TEXT[s.verdict], lines };
}
