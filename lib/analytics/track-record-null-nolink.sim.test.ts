import { describe, expect, it } from "vitest";
import { TRACK_RECORD } from "./track-record";
import { addScore, emptyTally, NULL_BARS, ownOnsets, replayWorld, reportTally, simWorld } from "./track-record-sim";
import { scoreTrackRecord } from "./track-record-stats";

// N1 of the track record's null simulations (docs/prereg/signal-track-record.md, fixed before this
// file first ran; it runs once): the whole backtest on worlds where the stocks ignore Kalshi, at
// the real replay's scale (6 stocks, 29 meeting periods). Each world is replayed by the frozen
// signal at 999 draws, its onsets scored on its own stocks, and the verdict taken as the real run
// will take it.

const SIMULATION_TIMEOUT = 2_400_000;
const WORLDS = [9_100_000, 9_100_001];

describe("N1: the whole backtest with no link", () => {
  const tally = emptyTally();
  for (const seed of WORLDS) {
    it(`world ${seed}: 6 stocks, 29 meetings`, () => {
      const start = performance.now();
      const world = simWorld({ seed, meetings: 29, tickers: 6 });
      const moments = replayWorld(world);
      const onsets = ownOnsets(world, moments);
      addScore(tally, scoreTrackRecord(onsets, TRACK_RECORD.horizons, { intervals: false }));
      tally.ms += performance.now() - start;
      const computed = moments.flat().filter((m) => m.rule !== "prefilter").length;
      console.log(`world ${seed}: ${moments.flat().length} moments, ${computed} computed, ${onsets.length} onsets`);
    }, SIMULATION_TIMEOUT);
  }

  it("stays within the bars", () => {
    reportTally("N1, no link (6 stocks × 29 meetings)", tally);
    expect(tally.runs).toBe(WORLDS.length);
    expect(tally.someOrBetter / tally.runs).toBeLessThanOrEqual(NULL_BARS.someOrBetter);
    expect(tally.holdsUp / tally.runs).toBeLessThanOrEqual(NULL_BARS.holdsUp);
  });
});
