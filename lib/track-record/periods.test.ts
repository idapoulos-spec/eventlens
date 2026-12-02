import { describe, expect, it } from "vitest";
import { meetingPeriods, newYorkHour, periodAt } from "./periods";

const DAY_MS = 24 * 60 * 60 * 1000;
const at = (iso: string) => Date.parse(iso);

describe("meeting periods", () => {
  const events = [
    { ticker: "KXFEDDECISION-26MAR", decision: at("2026-03-18T18:00:00Z") },
    { ticker: "KXFEDDECISION-26JAN", decision: at("2026-01-28T19:00:00Z") },
    { ticker: "KXFEDDECISION-26APR", decision: at("2026-04-29T18:00:00Z") },
    // More than 70 days after April: a meeting in between isn't stored.
    { ticker: "KXFEDDECISION-26JUL", decision: at("2026-07-29T18:00:00Z") },
    { ticker: "KXFEDDECISION-26SEP", decision: at("2026-09-16T18:00:00Z") },
  ];

  it("runs each from the previous stored decision, leaving out the first and any after a gap", () => {
    const { periods, skipped } = meetingPeriods(events);
    expect(periods.map((p) => [p.event, p.previous])).toEqual([
      ["KXFEDDECISION-26MAR", "KXFEDDECISION-26JAN"],
      ["KXFEDDECISION-26APR", "KXFEDDECISION-26MAR"],
      ["KXFEDDECISION-26SEP", "KXFEDDECISION-26JUL"],
    ]);
    expect(skipped).toEqual([
      { event: "KXFEDDECISION-26JAN", reason: "first" },
      { event: "KXFEDDECISION-26JUL", reason: "gap" },
    ]);
    expect(periods[0]).toMatchObject({ from: events[1].decision, to: events[0].decision });
  });

  it("finds the front meeting of an as-of time: the previous decision is in, the event's own is out", () => {
    const { periods } = meetingPeriods(events);
    expect(periodAt(periods, events[1].decision)?.event).toBe("KXFEDDECISION-26MAR");
    expect(periodAt(periods, events[0].decision - 1)?.event).toBe("KXFEDDECISION-26MAR");
    expect(periodAt(periods, events[0].decision)?.event).toBe("KXFEDDECISION-26APR");
    expect(periodAt(periods, events[2].decision + DAY_MS)).toBeNull();
  });
});

describe("newYorkHour", () => {
  it("is the hour in New York time, in winter and in summer", () => {
    expect(newYorkHour(at("2026-01-07T00:00:00Z"), 10)).toBe(at("2026-01-07T15:00:00Z"));
    expect(newYorkHour(at("2026-07-07T00:00:00Z"), 16)).toBe(at("2026-07-07T20:00:00Z"));
    // The Monday after the March switch.
    expect(newYorkHour(at("2026-03-09T00:00:00Z"), 13)).toBe(at("2026-03-09T17:00:00Z"));
  });
});
