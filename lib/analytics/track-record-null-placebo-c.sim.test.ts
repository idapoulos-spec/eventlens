import { describe, expect, it } from "vitest";
import { TRACK_RECORD } from "./track-record";
import { addScore, emptyTally, NULL_BARS, placeboOnsets, replayWorld, reportTally, simWorld } from "./track-record-sim";
import { scoreTrackRecord } from "./track-record-stats";

// N2 of the track record's null simulations (docs/prereg/signal-track-record.md, fixed before this
// file first ran; it runs once), setting N2-c: the whole backtest with signals that fire but have no
// edge. Each signal world (2 stocks, 8 meeting periods, the stocks following Kalshi by 0.3% per pp
// in the same hour and an hour later) is replayed by the frozen signal at 999 draws; its onsets are
// then scored on 125 independent placebo worlds (fresh seeds, the same calendar), whose stocks
// ignore everything the signal saw. N2-a…d are four settings, each with its own bars.

const SIMULATION_TIMEOUT = 2_400_000;
const SIGNAL_WORLDS = [9_110_004, 9_110_005];
const PLACEBOS = 125;
/** Placebo world j of signal world i (0…7 across N2-a…d). */
const placeboSeed = (i: number, j: number) => 9_120_000 + 1_000 * i + j;

describe("N2-c: the whole backtest, signals with no edge", () => {
  const tally = emptyTally();
  for (const seed of SIGNAL_WORLDS) {
    it(`signal world ${seed}, ${PLACEBOS} placebo worlds`, () => {
      const start = performance.now();
      const i = seed - 9_110_000;
      const world = simWorld({ seed, meetings: 8, tickers: 2, effect: 0.3, lead: 0.3 });
      const moments = replayWorld(world);
      const leans = moments.flat().filter((m) => m.onset).length;
      for (let j = 0; j < PLACEBOS; j++) {
        const placebo = simWorld({ seed: placeboSeed(i, j), meetings: 8, tickers: 2 });
        addScore(tally, scoreTrackRecord(placeboOnsets(moments, placebo), TRACK_RECORD.horizons, { intervals: false }));
      }
      tally.ms += performance.now() - start;
      console.log(`signal world ${seed}: ${leans} onsets`);
    }, SIMULATION_TIMEOUT);
  }

  it("stays within the bars", () => {
    reportTally("N2-c, signals with no edge (2 stocks × 8 meetings, 2 signal worlds × 125 placebos)", tally);
    expect(tally.runs).toBe(SIGNAL_WORLDS.length * PLACEBOS);
    expect(tally.someOrBetter / tally.runs).toBeLessThanOrEqual(NULL_BARS.someOrBetter);
    expect(tally.holdsUp / tally.runs).toBeLessThanOrEqual(NULL_BARS.holdsUp);
  });
});
