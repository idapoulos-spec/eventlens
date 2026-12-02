import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SCORING } from "@/lib/analytics/track-record-stats";
import type { TrackRecordResults } from "./results";

// The one real run's results (scripts/track-record-run.ts, 2026-12-01), frozen: the file never
// changes. It may hold counts and aggregates only: no price, price series, or per-signal return
// (Twelve Data's license), and a per-signal list of date, event, ticker, lean, and hit or miss.

const PATH = join(__dirname, "results-v1.json");
const text = readFileSync(PATH, "utf8");
const results = JSON.parse(text) as TrackRecordResults;

/** Every number in the file, by its path ("score.horizons.0.hits"), array indexes as digits. */
function numberPaths(value: unknown, path: string[] = []): string[] {
  if (typeof value === "number") return [path.join(".")];
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => numberPaths(v, [...path, k]));
  return [];
}

describe("the frozen results file", () => {
  it("is the one run's, unchanged", () => {
    expect(createHash("sha256").update(text).digest("hex").slice(0, 16)).toBe("15d7b3f4a01d09ea");
    expect(results.version).toBe(1);
    expect(results.prereg).toEqual({ file: "docs/prereg/signal-track-record.md", commit: "e78f21e" });
    expect(results.scope.events).toHaveLength(29);
  });

  it("holds numbers only as counts and aggregates, never in the per-signal list", () => {
    const allowed = [
      /^version$/,
      /^data\.bars\.[A-Z]+\.(halfHourly|daily)$/,
      /^data\.requests$/,
      /^deviations\.affectedOnsets$/,
      /^moments\.(total|computed|leanHours|holdRate)$/,
      /^moments\.rules\.[a-z_]+$/,
      /^score\.(onsets|unscored|onsetHours|meetings|buys|sells)$/,
      /^score\.worseAt\.\d+$/,
      /^score\.horizons\.\d+\.(horizon|n|hits|hitRate|chance|edge|p|holm|draws|meanReturn|meanP|meanDraws)$/,
      /^score\.horizons\.\d+\.(hitRateCi|meanCi)\.[01]$/,
      /^score\.horizons\.\d+\.detectable\.(some|holdsUp)$/,
    ];
    for (const p of numberPaths(results)) expect(allowed.some((a) => a.test(p)), p).toBe(true);
    for (const s of results.signals) {
      expect(Object.keys(s).sort()).toEqual(["date", "event", "hit1", "hit5", "lean", "ticker"]);
      expect(Object.values(s).some((v) => typeof v === "number")).toBe(false);
    }
  });

  it("agrees with itself: the verdict follows from the counts and the minimum sample", () => {
    const s = results.score;
    expect(s.onsets).toBe(results.signals.filter((x) => x.hit1 !== null && x.hit5 !== null).length);
    const short = s.onsets < SCORING.minOnsets || s.onsetHours < SCORING.minOnsetHours || s.meetings < SCORING.minMeetings || Math.min(s.buys, s.sells) < SCORING.minEachWay;
    expect(s.verdict === "not_enough").toBe(short);
    // Below the minimum, no p-value or interval is given.
    if (short) for (const h of s.horizons) expect([h.p, h.hitRateCi, h.meanP, h.meanCi]).toEqual([null, null, null, null]);
    expect(results.moments.leanHours).toBeGreaterThanOrEqual(s.onsets);
  });
});
