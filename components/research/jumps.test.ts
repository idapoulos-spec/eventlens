// Why a jobs event's event study has nothing to show, in plain English, and its jump sizes in jobs;
// CPI's and a Fed decision's wording stay as they were.

import { describe, expect, it } from "vitest";
import type { EventStudy } from "@/lib/analytics/event-study";
import { eventVariable } from "@/lib/expected/variable";
import { bannedIn, longest } from "../plain/test-helpers";
import { tooFewJumps, tooFewQuiet } from "./quiet";

const jobs = eventVariable({ unit: "thousand jobs", label: "the expected monthly jobs number", ladder: { kind: "payrolls", excluded: null, chances: null } });
const cpi = eventVariable({ unit: "bp", label: "the expected monthly CPI change", ladder: { excluded: null, chances: null } });
const fed = eventVariable({ unit: "bp", label: "the expected rate change", ladder: null });
const study = (rises: number, falls: number, detected = rises + falls) =>
  ({ offsets: [-5, 0, 5], rises: { n: rises }, falls: { n: falls }, baseline: { mean: null, n: 50 }, detected, skippedOverlap: 0, skippedEdge: detected - rises - falls, skippedMissing: 0 }) as unknown as EventStudy;
const at = { threshold: 20, resolution: "daily" as const };

describe("tooFewJumps", () => {
  it("says the jobs number never jumped that much, that such jumps are rare, and what to try", () => {
    const j = tooFewJumps({ ...at, variable: jobs, study: study(0, 0) })!;
    expect(j.title).toBe("Too few jumps for an event study");
    expect(j.message).toContain("In this window, the expected monthly jobs number never moved by 20 thousand jobs or more in one day.");
    expect(j.message).toContain("Daily moves that large are rare for jobs events: the median event has just one.");
    expect(j.message).toContain("Try a smaller jump size, or hourly results.");
    expect(bannedIn(j.message)).toEqual([]);
    expect(longest(j.message).words).toBeLessThanOrEqual(25);
  });

  it("says why jumps it found couldn't be studied", () => {
    expect(tooFewJumps({ ...at, variable: jobs, study: study(0, 0, 1) })!.message).toContain("once, but that jump was too close to the window’s edge or to missing prices to study");
    expect(tooFewJumps({ ...at, variable: jobs, study: study(0, 0, 2) })!.message).toContain("2 times, but each jump was");
  });

  it("speaks of hours at hourly results, without the daily rarity", () => {
    const j = tooFewJumps({ variable: jobs, study: study(0, 0), threshold: 2, resolution: "hourly" })!;
    expect(j.message).toContain("never moved by 2 thousand jobs or more in one hour.");
    expect(j.message).not.toContain("rare");
    expect(j.message).toContain("Try a smaller jump size.");
  });

  it("stays out of the way once any jump is counted, and for CPI and a Fed decision", () => {
    expect(tooFewJumps({ ...at, variable: jobs, study: study(1, 0) })).toBeNull();
    expect(tooFewJumps({ ...at, variable: cpi, study: study(0, 0) })).toBeNull();
    expect(tooFewJumps({ ...at, variable: fed, study: study(0, 0) })).toBeNull();
  });
});

describe("tooFewQuiet for jobs", () => {
  it("gives the jump size in thousands of jobs, and CPI's still in points", () => {
    const base = { stock: "KRE", benchmark: "SPY", threshold: 20, resolution: "daily" as const };
    expect(tooFewQuiet({ ...base, variable: jobs })!.message).toContain("the expected monthly jobs number jumped by 20 thousand jobs or more");
    expect(tooFewQuiet({ ...base, variable: cpi, threshold: 3 })!.message).toContain("jumped by 0.03 points or more");
  });
});
