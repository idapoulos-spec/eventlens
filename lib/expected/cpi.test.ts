// The CPI rules fixed in docs/prereg/kxcpi-rules.md, and how the app words and settles a ladder.

import { describe, expect, it } from "vitest";
import { coverageExclusion, coverageOf, CPI_RULES, cpiText, enoughCoverage, isTradingHour, listedExclusion, mapCpi, reportedNumber } from "./cpi";
import { closeBeforeRelease } from "./releases";
import { supportedEvent } from "./series";
import { CPI_STRIKES, cpiMarkets } from "./test-fixtures";
import { eventVariable, openingResolution, settingsOf } from "./variable";

const HOUR = 36e5;

describe("the rules", () => {
  it("are the committed ones", () => expect(CPI_RULES).toEqual({ minStrikes: 5, minCoverage: 0.5, coverageDays: 90 }));

  it("leave out short ladders and the shutdown's months", () => {
    expect(listedExclusion("KXCPI-26OCT", 5)).toBeNull();
    expect(listedExclusion("CPI-21JUN", 1)).toContain("only 1 strike (");
    expect(listedExclusion("CPI-22FEB", 4)).toContain("only 4 strikes (");
    for (const e of ["KXCPI-25OCT", "KXCPI-25NOV"]) expect(listedExclusion(e, 6)).toContain("shutdown");
    expect(listedExclusion("KXCPI-25DEC", 6)).toBeNull();
  });

  it("need half the trading hours, and never round a share up to enough", () => {
    expect(enoughCoverage({ valid: 224, hours: 448 })).toBe(true);
    // CPI-23MAY: 49.55%, which would round to 50%.
    expect(enoughCoverage({ valid: 222, hours: 448 })).toBe(false);
    expect(coverageExclusion({ valid: 222, hours: 448 })).toContain("Only 49% of");
    expect(coverageExclusion({ valid: 224, hours: 448 })).toBeNull();
    expect(coverageExclusion({ valid: 0, hours: 0 })).toBe("It has no trading hours yet.");
  });

  it("count only 10 AM to 4 PM New York hours on weekdays, in the last 90 days", () => {
    // Monday Oct 5, 2026 is EDT: 14:00 UTC is 10 AM.
    expect([13, 14, 20, 21].map((h) => isTradingHour(Date.UTC(2026, 9, 5, h)))).toEqual([false, true, true, false]);
    expect(isTradingHour(Date.UTC(2026, 9, 4, 15))).toBe(false);
    expect(isTradingHour(Date.UTC(2026, 9, 5, 14, 30))).toBe(false);
    const end = Date.UTC(2026, 9, 5, 21);
    const marks = Array.from({ length: 100 * 24 }, (_, i) => ({ t: end - (i + 1) * HOUR, value: i % 2 ? 1 : null }));
    const all = coverageOf(marks, -Infinity, end);
    expect(all.hours).toBeLessThanOrEqual(65 * 7);
    expect(coverageOf(marks, end - 10 * HOUR, end).hours).toBe(7);
  });
});

describe("reading a ladder", () => {
  it("gives each strike in hundredths of a point, so −0.1 and 0.3 stay exact", () => {
    const markets = cpiMarkets("KXCPI-26SEP", { status: "active", open: 0, close: 1, strikes: [[-0.1, 0.9], [0, 0.8], [0.3, 0.3]] });
    expect(mapCpi(markets).outcomes.map((o) => o.value)).toEqual([-10, 0, 30]);
  });

  it("finds the number an event settled on, or which end it fell off", () => {
    const at = (reported: number) => cpiMarkets("KXCPI-26SEP", { status: "finalized", open: 0, close: 1, reported }).map((m, i) => ({ value: CPI_STRIKES[i][0] * 100, result: m.result ?? null }));
    expect(reportedNumber(at(0.3))).toBe("0.3%");
    expect(reportedNumber(at(0.1))).toBe("0.1%");
    expect(reportedNumber(at(-0.2))).toBe("0.0% or less");
    expect(reportedNumber(at(0.9))).toBe("above 0.5%");
    expect(reportedNumber([{ value: 0, result: null }])).toBeNull();
    expect(cpiText(-10)).toBe("−0.1%");
  });

  it("never counts trading after the release", () => {
    // 26NOV comes out Dec 10, 2026, 8:30 AM EST (13:30 UTC), whatever Kalshi's close says.
    const release = Date.UTC(2026, 11, 10, 13, 30);
    expect(closeBeforeRelease("KXCPI-26NOV", release + 5 * HOUR)).toBe(release);
    expect(closeBeforeRelease("KXCPI-26NOV", release - 5 * 60_000)).toBe(release - 5 * 60_000);
  });
});

describe("what Research studies", () => {
  it("is CPI's own variable: its jump sizes, daily results, and a 0.1-point step", () => {
    const cpi = supportedEvent("KXCPI-26NOV")!;
    const v = eventVariable({ unit: cpi.unit, label: cpi.label, ladder: { excluded: null, chances: null } });
    expect(v.defaultThreshold).toEqual({ hourly: 1, daily: 3 });
    expect(openingResolution(v)).toBe("daily");
    expect(settingsOf(v)?.size).toMatchObject({ scale: 10, per: "0.1-point rise" });
  });

  it("is unchanged for a Fed decision, which opens on hourly", () => {
    const fed = supportedEvent("KXFEDDECISION-26DEC")!;
    const v = eventVariable({ unit: fed.unit, label: fed.label, ladder: null });
    expect(settingsOf(v)).toBeNull();
    expect(openingResolution(v)).toBe("hourly");
  });

  it("covers CPI events, not single strikes or other CPI series", () => {
    expect(supportedEvent("KXCPI-26NOV")?.ladder).toBe("cpi");
    expect(supportedEvent("CPI-23MAY")?.ladder).toBe("cpi");
    for (const t of ["KXCPI-26NOV-T0.3", "KXCPICORE-26NOV", "KXCPIYOY-26NOV", "KXECONSTATCPI-26NOV"]) expect(supportedEvent(t), t).toBeNull();
  });
});
