// The event panel for a jobs ladder: levels and changes in thousands of jobs, no weights, the methods
// text the rules ask for (docs/prereg/kxpayrolls-rules.md), and the chance of each range.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EventAnalysis, EventOutcome } from "@/lib/expected/types";
import { plainText } from "../plain/test-helpers";
import { EventPanel } from "./EventPanel";
import { ReportedChances } from "./ReportedChances";
import { chancesSubtitle, definitionText, formatJobs, formatLevel, MISSING_TEXT, reportedName } from "./text";

const T = Date.UTC(2026, 11, 4, 17);
const none = { value: null, from: null, unavailable: "no_current" as const };
const outcome = (strike: number, p: number): EventOutcome =>
  ({ ticker: `KXPAYROLLS-26DEC-T${strike * 1000}`, label: `Above ${(strike * 1000).toLocaleString("en-US")}`, value: strike, mappedBy: "strike_and_label", suffix: "agrees", p, weight: null, rule: 1, bid: p - 0.01, ask: p + 0.01, status: "active", result: null, reason: null }) as unknown as EventOutcome;

const event = (over: Partial<EventAnalysis> = {}): EventAnalysis =>
  ({
    ticker: "KXPAYROLLS-26DEC",
    title: "Jobs in December",
    subtitle: null,
    unit: "thousand jobs",
    label: "the expected monthly jobs number",
    mutuallyExclusive: false,
    problem: null,
    phase: "open",
    firstClose: T + 864e5,
    decided: null,
    window: { start: T - 864e5, end: null },
    from: T - 90 * 864e5,
    to: T,
    fetchedAt: T,
    ladder: { kind: "payrolls", excluded: null, chances: null },
    outcomes: [outcome(50, 0.6), outcome(75, 0.3)],
    current: { t: T, value: 81.38, sumP: null, openSet: ["KXPAYROLLS-26DEC-T50000"], missing: null },
    change1h: { value: 2.5, from: T - 36e5, unavailable: null },
    change24h: none,
    marks: [],
    chart: [],
    weights: [],
    provenance: { storedThrough: null, liveFrom: null, liveFailed: false },
    historyError: null,
    ...over,
  }) as unknown as EventAnalysis;
const text = (e: EventAnalysis) => plainText(renderToStaticMarkup(<EventPanel event={e} />)).replace(/\s+/g, " ");

describe("a jobs event's panel", () => {
  it("gives the level and its change in thousands of jobs, and no weights", () => {
    const t = text(event());
    expect(t).toContain("+81.4k jobs");
    expect(t).toContain("+2.50 thousand jobs");
    expect(t).not.toMatch(/Σp|Weight|%\)|bp\b/);
  });

  it("says the ends understate extreme months", () => {
    expect(text(event())).toContain("A number past the lowest or highest strike counts as half a step past it");
    expect(text(event())).toContain("So E understates extreme months");
  });

  it("links its own glossary entry, and no other", () => {
    const marks = [...renderToStaticMarkup(<EventPanel event={event()} />).matchAll(/<span data-term=""[^>]*><button[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(marks).toEqual(["expected monthly jobs number"]);
  });

  it("says there's no exact-value market to check against", () => {
    expect(text(event())).toContain("Kalshi has no market on the exact number, so there’s nothing to check E against.");
  });

  it("says daily jumps are rare, so the event study often has too few", () => {
    expect(text(event())).toContain("Daily moves of 20 thousand jobs or more are rare: the median event has just one, so the event study often has too few to say anything.");
  });

  it("says an hour without any quote has no value", () => {
    expect(text(event())).toContain("E is missing, never carried over, when no strike has a usable quote");
    expect(text(event({ current: { t: T, value: null, sumP: null, openSet: [], missing: "no_quote" } }))).toContain(`Missing: ${MISSING_TEXT.no_quote}`);
  });

  it("keeps CPI's and a Fed decision's words", () => {
    const cpi = { unit: "bp", label: "the expected monthly CPI change", ladder: { excluded: null, chances: null } };
    expect(definitionText(cpi)).toContain("the 0.1 points to the next one");
    expect(definitionText(cpi)).not.toContain("jobs");
    expect(definitionText({ ...cpi, ladder: { kind: "cpi", excluded: null, chances: null } })).toBe(definitionText(cpi));
    expect(formatLevel(cpi, 27)).toBe("+0.27%");
    expect(reportedName(cpi)).toBe("the monthly CPI change");
    expect(chancesSubtitle(cpi)).toBe("The chance of each reported monthly CPI change");
    expect(definitionText({ unit: "bp", label: "the expected rate change", ladder: null })).not.toContain("jobs");
  });

  it("says what a settled event reported", () => {
    expect(text(event({ phase: "settled", decided: { ticker: "KXPAYROLLS-26DEC-T50000", label: "57,000" } }))).toContain("Event settled: Kalshi counted the monthly jobs number as 57,000");
  });

  it("says why an event is left out, and still lists its prices", () => {
    const t = text(event({ ladder: { kind: "payrolls", excluded: "The 2025 government shutdown delayed this month’s report.", chances: null }, current: null }));
    expect(t).toContain("Left out of the study");
    expect(t).toContain("shutdown");
    expect(t).toContain("Above 50,000");
  });

  it("formats jobs levels short for an axis and in full elsewhere", () => {
    expect(formatJobs(81.38)).toBe("+81.4k jobs");
    expect(formatJobs(-92, 0, true)).toBe("−92k");
    expect(formatJobs(null)).toBe("—");
  });

  it("draws one labeled bar per range", () => {
    const html = renderToStaticMarkup(
      <ReportedChances
        chances={[
          { label: "−25k or less", p: 0.05 },
          { label: "101k to 150k", p: 0.07 },
        ]}
      />,
    );
    expect(plainText(html).replace(/\s+/g, " ")).toMatch(/−25k or less ?5\.0%.*101k to 150k ?7\.0%/);
  });
});
