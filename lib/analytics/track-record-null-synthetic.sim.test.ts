import { describe, expect, it } from "vitest";
import { mayLean, replayPeriod, signalAt, TRACK_RECORD, type Moment } from "./track-record";
import { addScore, emptyTally, NULL_BARS, reportTally, simWorld, SYNTHETIC_DESIGNS, syntheticOnsets } from "./track-record-sim";
import { SCORING, scoreTrackRecord } from "./track-record-stats";
import { computeChanges } from "./changes";

// N3 of the track record's null simulations (docs/prereg/signal-track-record.md, fixed before this
// file first ran; it runs once): the scoring alone, on synthetic onsets whose outcomes don't depend
// on their leans, at exactly the minimum sample (30 onsets, 15 onset hours, 8 meetings, at least 5
// each way) and at about 100 onsets, with drift, overlapping windows, stocks sharing an hour, lean
// imbalance, and heavy tails (track-record-sim.ts syntheticOnsets). Each design has its own bars.
// Reported without a bar: power with a real edge, next to the detectable edge the scoring states.
// And one check of the replay itself: replaying every hour gives the same labels as the prefilter.

const SIMULATION_TIMEOUT = 2_400_000;
const RUNS = 2_000;
const POWER_RUNS = 500;
const DESIGNS = Object.keys(SYNTHETIC_DESIGNS);

/**
 * Two designs missed the prereg's 5.2% bar for a false "Some evidence" or better in the single run
 * of 2026-12-01 (docs/prereg/signal-track-record-results.md): both at exactly the minimum sample
 * (30 onsets, 15 onset hours, 8 meetings). At the user's decision (2026-12-01), the method is kept,
 * the measured rates are disclosed, and only these two bars are loosened to them; nothing was re-run.
 * Every other bar, and every "Holds up so far" bar, is the prereg's.
 */
const LOOSENED_SOME_BAR: Record<string, number> = {
  // Measured 5.7% (114 of 2,000) ± 0.5, 95% range 4.8–6.8%.
  "minimum, balanced": 114 / 2_000,
  // Measured 5.5% (110 of 2,000) ± 0.5, 95% range 4.6–6.6%.
  "minimum, 85% Buy": 110 / 2_000,
};

describe("N3: the scoring on synthetic onsets with no edge", () => {
  for (const [d, name] of DESIGNS.entries()) {
    it(`${name}: within the bars`, () => {
      const start = performance.now();
      const tally = emptyTally();
      for (let r = 0; r < RUNS; r++) addScore(tally, scoreTrackRecord(syntheticOnsets(SYNTHETIC_DESIGNS[name], 9_130_000 + 10_000 * d + r, SCORING.minEachWay), TRACK_RECORD.horizons, { intervals: false }));
      tally.ms = performance.now() - start;
      reportTally(`N3, ${name}`, tally);
      // The designs meet the minimum sample in every run.
      expect(tally.verdicts.not_enough).toBe(0);
      expect(tally.someOrBetter / tally.runs).toBeLessThanOrEqual(LOOSENED_SOME_BAR[name] ?? NULL_BARS.someOrBetter);
      expect(tally.holdsUp / tally.runs).toBeLessThanOrEqual(NULL_BARS.holdsUp);
    }, SIMULATION_TIMEOUT);
  }

  // With a real edge: reported, without a bar.
  for (const [p, name] of ["minimum, balanced", "about 100 onsets, balanced"].entries()) {
    for (const [e, edge] of [0.5, 1].entries()) {
      it(`${name}, outcomes shifted ${edge} sd the lean's way: power, reported`, () => {
        const tally = emptyTally();
        let edges = 0;
        let detectable = 0;
        for (let r = 0; r < POWER_RUNS; r++) {
          const s = scoreTrackRecord(syntheticOnsets({ ...SYNTHETIC_DESIGNS[name], edge }, 9_180_000 + 10_000 * (2 * p + e) + r, SCORING.minEachWay), TRACK_RECORD.horizons, { intervals: false });
          addScore(tally, s);
          edges += s.horizons[0].edge!;
          detectable += s.horizons[0].detectable!.some;
        }
        reportTally(`N3 power, ${name}, shift ${edge} sd`, tally);
        console.log(
          `  1-session edge over the random lean: mean ${((100 * edges) / POWER_RUNS).toFixed(1)} points; stated detectable edge ("Some evidence", 80%): mean ${((100 * detectable) / POWER_RUNS).toFixed(1)} points`,
        );
        expect(tally.runs).toBe(POWER_RUNS);
      }, SIMULATION_TIMEOUT);
    }
  }
});

describe("the replay's prefilter", () => {
  // A test-coverage fix (2026-12-01, the user's request), not a rule change: the first version ran on
  // seed 9,250,000, whose meeting had no lean, so it never showed the prefilter keeping one. Seed
  // 9,260,000 is the first fresh seed from 9,260,000 whose meeting leans (5 hours, found from the
  // prefiltered labels alone); every hour's label must match, the leans included.
  it("gives the same labels as computing the frozen signal at every hour, leans included (one signal-world meeting)", () => {
    const world = simWorld({ seed: 9_260_000, meetings: 1, tickers: 1, effect: 0.3, lead: 0.3 });
    const period = { ...world.periods[0], segments: [{ from: -Infinity, rows: world.tickers[0].rows }] };
    const filtered = replayPeriod(period, world.closes);
    const rows = world.tickers[0].rows;
    const { changes } = computeChanges([...rows], TRACK_RECORD.scale);
    let skipped = 0;
    const every: Moment["label"][] = [];
    for (const row of rows) {
      const asOf = row.t + TRACK_RECORD.asOfDelayMs;
      if (asOf < period.from || asOf >= period.to) continue;
      if (!mayLean(changes, row, "hourly", TRACK_RECORD.threshold)) skipped++;
      const d = signalAt({ rows, closes: world.closes, asOf }).decision;
      every.push(d.label === "buy" || d.label === "sell" ? d.label : "hold");
    }
    expect(every).toEqual(filtered.map((m) => m.label));
    expect(skipped).toBeGreaterThan(100);
    // The leans themselves: every hour where the full computation leans, the prefiltered replay does too.
    const leans = every.flatMap((l, i) => (l === "hold" ? [] : [i]));
    expect(leans.length).toBeGreaterThan(0);
    for (const i of leans) expect(filtered[i].label).toBe(every[i]);
    console.log(`prefilter check, seed 9,260,000: ${every.length} moments, ${skipped} skipped by the prefilter, ${leans.length} lean hours, all labels identical`);
  }, SIMULATION_TIMEOUT);
});
