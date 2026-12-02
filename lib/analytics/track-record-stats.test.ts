import { describe, expect, it } from "vitest";
import { mulberry32 } from "./random";
import { meanTest, SCORING, scoreTrackRecord, slopeTest, type ScoredOnset } from "./track-record-stats";

const HORIZONS = [1, 5];

/** Brute force: rebuild s under b = b0 with one weight per cluster, refit OLS, and studentize with cluster-robust errors. */
function bruteSlopeT(d: number[], s: number[], g: number[], w: Float64Array, b0: number): number {
  const n = d.length;
  const mean = (v: number[]) => v.reduce((a, x) => a + x, 0) / n;
  const a0 = mean(s.map((v, i) => v - b0 * d[i]));
  const u = s.map((v, i) => v - a0 - b0 * d[i]);
  const star = d.map((di, i) => a0 + b0 * di + w[g[i]] * u[i]);
  const dBar = mean(d);
  const sBar = mean(star);
  const x = d.map((v) => v - dBar);
  const sxx = x.reduce((a, v) => a + v * v, 0);
  const b = x.reduce((a, v, i) => a + v * (star[i] - sBar), 0) / sxx;
  const e = star.map((v, i) => v - sBar - b * x[i]);
  const scores = new Float64Array(w.length);
  x.forEach((v, i) => (scores[g[i]] += v * e[i]));
  const se = Math.sqrt(scores.reduce((a, v) => a + v * v, 0)) / sxx;
  return Math.abs(b - b0) / se;
}

function bruteMeanT(y: number[], g: number[], w: Float64Array, m0: number): number {
  const n = y.length;
  const star = y.map((v, i) => m0 + w[g[i]] * (v - m0));
  const m = star.reduce((a, v) => a + v, 0) / n;
  const scores = new Float64Array(w.length);
  star.forEach((v, i) => (scores[g[i]] += v - m));
  const se = Math.sqrt(scores.reduce((a, v) => a + v * v, 0)) / n;
  return Math.abs(m - m0) / se;
}

describe("the closed-form wild cluster bootstrap", () => {
  const rng = mulberry32(9_099_101);
  const n = 40;
  const clusters = 9;
  const g = Array.from({ length: n }, (_, i) => i % clusters);
  const d = Array.from({ length: n }, () => (rng() < 0.6 ? 1 : -1));
  const s = Array.from({ length: n }, () => (rng() < 0.5 ? 1 : -1));
  const y = Array.from({ length: n }, () => rng() - 0.45);

  it("matches refitting by brute force, for the slope and the mean, at several null values", () => {
    const slope = slopeTest(d, s, g, clusters);
    const mean = meanTest(y, g, clusters);
    for (let k = 0; k < 20; k++) {
      const w = Float64Array.from({ length: clusters }, () => [-1.2247, -1, -0.7071, 0.7071, 1, 1.2247][Math.floor(rng() * 6)]);
      for (const b0 of [0, 0.1, -0.3]) expect(slope.draw(w, b0)).toBeCloseTo(bruteSlopeT(d, s, g, w, b0), 9);
      for (const m0 of [0, 0.02]) expect(mean.draw(w, m0)).toBeCloseTo(bruteMeanT(y, g, w, m0), 9);
    }
    // With weights of 1 everywhere, a draw reproduces the data.
    const ones = new Float64Array(clusters).fill(1);
    expect(slope.draw(ones, 0)).toBeCloseTo(slope.observed(0), 9);
    expect(mean.draw(ones, 0)).toBeCloseTo(mean.observed(0), 9);
  });
});

/** Onsets: `perMeeting` meetings of `hours` onset hours, `tickers` onsets each, all leaning `lean(hour)`. */
function onsets({ meetings, hours, tickers, lean, outcome }: { meetings: number; hours: number; tickers: number; lean: (k: number) => 1 | -1; outcome: (k: number, j: number, d: number) => [number, number] }): ScoredOnset[] {
  const out: ScoredOnset[] = [];
  let k = 0;
  for (let m = 0; m < meetings; m++)
    for (let h = 0; h < hours; h++, k++)
      for (let j = 0; j < tickers; j++) {
        const direction = lean(k);
        out.push({ meeting: `M${m}`, hour: `M${m}:${h}`, ticker: `T${j}`, direction, returns: outcome(k, j, direction) });
      }
  return out;
}

describe("scoring the track record", () => {
  it("is 'Not enough history yet' below any part of the minimum, with counts but no p-value", () => {
    const base = { meetings: 8, hours: 2, tickers: 2, lean: (k: number) => (k % 2 ? 1 : -1) as 1 | -1, outcome: (): [number, number] => [0.01, 0.02] };
    // 32 onsets, 16 hours, 8 meetings, 16 each way: enough.
    expect(scoreTrackRecord(onsets(base), HORIZONS, { intervals: false }).verdict).not.toBe("not_enough");
    const cases: [Partial<typeof base>, string][] = [
      [{ meetings: 7, hours: 2, tickers: 3 }, "meetings"],
      [{ hours: 1, tickers: 4 }, "onset_hours"],
      [{ tickers: 1 }, "onsets"],
      [{ lean: (k: number) => (k < 2 ? -1 : 1) }, "each_way"],
    ];
    for (const [over, rule] of cases) {
      const r = scoreTrackRecord(onsets({ ...base, ...over }), HORIZONS, { intervals: false });
      expect(r.verdict).toBe("not_enough");
      expect(r.short).toContain(rule);
      for (const h of r.horizons) expect([h.p, h.chance, h.hitRateCi, h.meanP, h.detectable]).toEqual([null, null, null, null, null]);
    }
  });

  it("counts a zero return as wrong, and leaves out an onset with a missing return", () => {
    const list = onsets({ meetings: 8, hours: 2, tickers: 2, lean: (k) => (k % 2 ? 1 : -1), outcome: () => [0, 0.01] });
    list.push({ ...list[0], hour: "extra", returns: [null, 0.01] });
    const r = scoreTrackRecord(list, HORIZONS, { intervals: false });
    expect(r.unscored).toBe(1);
    expect(r.horizons[0].hits).toBe(0);
    expect(r.horizons[1].hits).toBe(16);
  });

  it("measures the edge over a random lean with the same mix, so drift alone isn't an edge", () => {
    // Every stock rose, and 3 in 4 leans were Buy: 75% right, exactly what a random lean with the same mix gets.
    const list = onsets({ meetings: 10, hours: 4, tickers: 1, lean: (k) => (k % 4 === 0 ? -1 : 1), outcome: () => [0.01, 0.02] });
    const h = scoreTrackRecord(list, HORIZONS).horizons[0];
    expect(h.hitRate).toBe(0.75);
    expect(h.chance).toBeCloseTo(0.75, 12);
    expect(h.edge).toBeCloseTo(0, 12);
  });

  it("finds a strong edge, and none in noise", () => {
    const rng = mulberry32(9_099_202);
    const noise = () => (rng() - 0.5) * 0.02;
    const right = onsets({ meetings: 12, hours: 3, tickers: 2, lean: () => (rng() < 0.5 ? 1 : -1), outcome: (_k, _j, d) => [d * 0.01 + noise() * 0.3, d * 0.02 + noise() * 0.3] });
    const strong = scoreTrackRecord(right, HORIZONS);
    expect(strong.verdict).toBe("holds_up");
    expect(strong.horizons[0].draws).toBe(SCORING.refinedDraws);
    expect(strong.horizons[0].holm).toBeGreaterThanOrEqual(strong.horizons[0].p!);
    const [lo, hi] = strong.horizons[0].hitRateCi!;
    expect(lo).toBeGreaterThan(strong.horizons[0].chance!);
    expect(hi).toBeGreaterThanOrEqual(lo);

    const wrong = scoreTrackRecord(
      right.map((o) => ({ ...o, direction: -o.direction as 1 | -1 })),
      HORIZONS,
      { intervals: false },
    );
    expect(wrong.verdict).toBe("no_evidence");
    expect(wrong.worseAt).toEqual([1, 5]);

    const flat = scoreTrackRecord(onsets({ meetings: 12, hours: 3, tickers: 2, lean: () => (rng() < 0.5 ? 1 : -1), outcome: () => [noise(), noise()] }), HORIZONS);
    // The hit rate's interval leaves out chance exactly when p < 0.05: both come from the same test.
    for (const h of [...flat.horizons, ...strong.horizons]) {
      const [lo, hi] = h.hitRateCi!;
      expect(lo > h.chance! || hi < h.chance!).toBe(h.p! < 0.05);
    }
    expect(flat.horizons[0].detectable!.holdsUp).toBeGreaterThan(flat.horizons[0].detectable!.some);
  });

  it("needs the Holm-adjusted p under 0.01 and a positive mean return for 'Holds up so far'", () => {
    // A modest edge: significant at 5% but not at Holm 1%.
    const rng = mulberry32(9_099_303);
    const verdicts = new Set<string>();
    for (let k = 0; k < 30 && !verdicts.has("some_evidence"); k++) {
      const list = onsets({ meetings: 10, hours: 3, tickers: 1, lean: () => (rng() < 0.5 ? 1 : -1), outcome: (_k, _j, d) => [d * 0.004 + (rng() - 0.5) * 0.02, (rng() - 0.5) * 0.02] });
      const r = scoreTrackRecord(list, HORIZONS, { intervals: false });
      verdicts.add(r.verdict);
      if (r.verdict === "some_evidence") {
        const h = r.horizons.find((x) => x.edge! > 0 && x.p! < 0.05)!;
        expect(h.holm! >= 0.01 || h.meanReturn! <= 0 || h.meanP! >= 0.05).toBe(true);
      }
    }
    expect(verdicts.has("some_evidence")).toBe(true);
  });
});
