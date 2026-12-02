import { describe, expect, it } from "vitest";
import { SCORING, type HorizonScore, type TrackRecordScore, type Verdict } from "@/lib/analytics/track-record-stats";
import type { TrackRecordResults } from "@/lib/track-record/results";
import { signalScenarios } from "./scenarios";
import { bottomLineSignal } from "./signal";
import { gradeLevel, longest, ODDS, signalBannedIn } from "./test-helpers";
import { SOME_EVIDENCE_FALSE_PCT, TRACK_RECORD_RESULTS, trackRecordText, VERDICT_TEXT } from "./trackRecord";

// The track record's words (trackRecord.ts): what the one real run found, said as the card says
// things, and never changing the signal itself.

const horizon = (h: number, over: Partial<HorizonScore> = {}): HorizonScore => ({
  horizon: h,
  n: 40,
  hits: 26,
  hitRate: 0.65,
  tested: true,
  chance: 0.51,
  edge: 0.14,
  p: 0.004,
  holm: 0.008,
  draws: 19_999,
  hitRateCi: [0.55, 0.75],
  meanReturn: 0.002,
  meanP: 0.01,
  meanDraws: 19_999,
  meanCi: [0.001, 0.004],
  detectable: { some: 0.2, holdsUp: 0.28 },
  ...over,
});

/** The frozen results with another score: one per verdict, and a below-minimum record that did lean. */
function withScore(verdict: Verdict, over: Partial<TrackRecordScore> = {}): TrackRecordResults {
  const score: TrackRecordScore = {
    verdict,
    onsets: 40,
    unscored: 0,
    onsetHours: 22,
    meetings: 11,
    buys: 24,
    sells: 16,
    short: [],
    horizons: [horizon(1), horizon(5)],
    worseAt: [],
    ...over,
  };
  return { ...TRACK_RECORD_RESULTS, score };
}

const RECORDS: [string, TrackRecordResults][] = [
  ["the frozen run", TRACK_RECORD_RESULTS],
  ["below the minimum, with leans", withScore("not_enough", { onsets: 12, onsetHours: 7, meetings: 5, short: ["onsets", "onset_hours", "meetings"], horizons: [horizon(1, { n: 12, hits: 7, tested: false }), horizon(5, { n: 12, hits: 5, tested: false })] })],
  ["no evidence", withScore("no_evidence", { horizons: [horizon(1, { hitRate: 0.5, hits: 20, p: 0.9 }), horizon(5, { hitRate: 0.48, hits: 19, p: 0.7 })] })],
  ["no evidence, worse than chance", withScore("no_evidence", { horizons: [horizon(1, { hitRate: 0.35, hits: 14, edge: -0.16, p: 0.01 }), horizon(5)], worseAt: [1] })],
  ["some evidence", withScore("some_evidence")],
  ["holds up so far", withScore("holds_up")],
];

describe("the track record's words", () => {
  it("say the one run's verdict plainly: no signals, so not enough history yet", () => {
    const t = trackRecordText();
    expect(TRACK_RECORD_RESULTS.score.verdict).toBe("not_enough");
    expect(t.verdict).toBe("Not enough history yet");
    expect(t.lines[0]).toBe("0 signals from 0 separate market moves.");
    expect(t.lines).toContain("The signal never leaned in the replay.");
    expect(t.lines).toContain("A one-time replay of 29 past Fed decisions, May 2023 to Oct 2026, with QQQ, TLT, JPM, KRE, XLF, and NVDA against SPY.");
  });

  it("give every verdict its label, and 'Some evidence' its false-positive rate at small samples", () => {
    for (const [, r] of RECORDS) expect(trackRecordText(r).verdict).toBe(VERDICT_TEXT[r.score.verdict]);
    // The null simulations' 5.7% (114 of 2,000) at the minimum sample, rounded.
    expect(SOME_EVIDENCE_FALSE_PCT).toBe(Math.round((100 * 114) / 2_000));
    expect(trackRecordText(withScore("some_evidence")).lines).toContain(`At small samples, this label can appear about ${SOME_EVIDENCE_FALSE_PCT}% of the time even when the signal has no real edge.`);
    expect(trackRecordText(withScore("no_evidence")).lines).toContain("That’s no better than chance.");
    expect(trackRecordText(RECORDS[3][1]).lines).toContain("It was wrong more often than chance after 1 trading day.");
  });

  it("hold only numbers from the results file and the scoring's constants", () => {
    for (const [name, r] of RECORDS) {
      const s = r.score;
      const allowed = new Set<string>([
        String(s.onsets),
        String(s.onsetHours),
        String(r.scope.events.length),
        "2023",
        "2026",
        // "95% range": the intervals' level.
        "95",
        ...[SCORING.minOnsets, SCORING.minOnsetHours, SCORING.minMeetings, SCORING.minEachWay, SOME_EVIDENCE_FALSE_PCT].map(String),
        ...s.horizons.flatMap((h) => [String(h.horizon), String(h.hits), String(h.n), ...[h.hitRate, h.chance, ...(h.hitRateCi ?? [])].flatMap((v) => (v === null ? [] : [String(Math.round(100 * v))]))]),
      ]);
      const text = trackRecordText(r).lines.join(" ");
      for (const n of text.match(/\d+/g) ?? []) expect(allowed.has(n), `${name}: ${n}`).toBe(true);
    }
  });

  it("follow the card's language rules for every verdict", () => {
    for (const [name, r] of RECORDS) {
      const t = trackRecordText(r);
      const text = [t.title, t.verdict, ...t.lines].join("\n");
      expect(signalBannedIn(text, "SPY"), name).toEqual([]);
      expect(text.match(ODDS), name).toBeNull();
      expect(longest(text).words, `${name}: ${longest(text).sentence}`).toBeLessThanOrEqual(25);
      expect(gradeLevel(text), name).toBeLessThanOrEqual(9);
    }
  });

  it("never change the signal: its label, level, reason, chips, rules, and disclaimer are the same whatever the verdict", () => {
    for (const s of signalScenarios()) {
      const input = s.input!;
      const card = s.summary.level === "nothing_stood_out" ? "no_clear_link" : s.summary.level;
      const withoutRecord = (r: TrackRecordResults) => ({ ...bottomLineSignal(input, card, [], r), trackRecord: null });
      const [first, ...rest] = RECORDS.map(([, r]) => withoutRecord(r));
      for (const other of rest) expect(other, s.name).toEqual(first);
    }
  });
});
