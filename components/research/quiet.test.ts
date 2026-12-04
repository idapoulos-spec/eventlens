// Why a CPI event's market-adjusted event study can't run, in plain English; other pages keep their wording.

import { describe, expect, it } from "vitest";
import { eventVariable } from "@/lib/expected/variable";
import { bannedIn, longest } from "../plain/test-helpers";
import { missingPaths, tooFewQuiet } from "./quiet";

const cpi = eventVariable({ unit: "bp", label: "the expected monthly CPI change", ladder: { excluded: null, chances: null } });
const fed = eventVariable({ unit: "bp", label: "the expected rate change", ladder: null });
const at = { stock: "TLT", benchmark: "SPY", threshold: 3, resolution: "daily" as const };

describe("tooFewQuiet", () => {
  it("says it's too few quiet days, what counts as quiet, and the jump size in points", () => {
    const q = tooFewQuiet({ ...at, variable: cpi })!;
    expect(q.title).toBe("The event study can’t run: too few quiet days");
    expect(q.message).toContain("at least 10 quiet trading days to learn how TLT usually moves with SPY");
    expect(q.message).toContain("no jump within 5 trading days of it");
    expect(q.message).toContain("the expected monthly CPI change jumped by 0.03 points or more");
    expect(bannedIn(q.message)).toEqual([]);
    expect(longest(q.message).words).toBeLessThanOrEqual(25);
  });

  it("speaks of hours at hourly results", () => {
    const q = tooFewQuiet({ ...at, variable: cpi, threshold: 0.5, resolution: "hourly" })!;
    expect(q.title).toContain("too few quiet hours");
    expect(q.message).toContain("0.005 points");
  });

  it("leaves a Fed decision’s wording alone", () => {
    expect(tooFewQuiet({ ...at, variable: fed })).toBeNull();
    expect(missingPaths(fed, "daily")).toBe("Too few intervals fall outside the jump windows to estimate the event study’s beta, so its beta-adjusted paths are missing.");
    expect(missingPaths(cpi, "daily")).toContain("too few quiet days");
  });
});
