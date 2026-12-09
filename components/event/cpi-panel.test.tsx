// The event panel for a CPI ladder: levels in percent, no weights (the strikes aren't exclusive), and
// why a left-out event has no expected value.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EventAnalysis, EventOutcome } from "@/lib/expected/types";
import { plainText } from "../plain/test-helpers";
import { EventPanel } from "./EventPanel";
import { ReportedChances } from "./ReportedChances";
import { definitionText, formatLevel } from "./text";

const T = Date.UTC(2026, 11, 4, 17);
const none = { value: null, from: null, unavailable: "no_current" as const };
const outcome = (strike: number, p: number): EventOutcome =>
  ({ ticker: `KXCPI-26NOV-T${strike}`, label: `Above ${strike}%`, value: strike * 100, mappedBy: "strike_and_label", suffix: "agrees", p, weight: null, rule: 1, bid: p - 0.01, ask: p + 0.01, status: "active", result: null, reason: null }) as unknown as EventOutcome;

const event = (over: Partial<EventAnalysis> = {}): EventAnalysis => ({
  ticker: "KXCPI-26NOV",
  title: "CPI in November",
  subtitle: null,
  unit: "bp",
  label: "the expected monthly CPI change",
  mutuallyExclusive: false,
  problem: null,
  phase: "open",
  firstClose: T + 864e5,
  decided: null,
  window: { start: T - 864e5, end: null },
  from: T - 90 * 864e5,
  to: T,
  fetchedAt: T,
  ladder: { excluded: null, chances: null },
  outcomes: [outcome(0.2, 0.6), outcome(0.3, 0.2)],
  current: { t: T, value: 27, sumP: null, openSet: ["KXCPI-26NOV-T0.2"], missing: null },
  change1h: { value: 1.2, from: T - 36e5, unavailable: null },
  change24h: none,
  marks: [],
  chart: [],
  weights: [],
  provenance: { storedThrough: null, liveFrom: null, liveFailed: false },
  historyError: null,
  ...over,
} as unknown as EventAnalysis);
const text = (e: EventAnalysis) => plainText(renderToStaticMarkup(<EventPanel event={e} />)).replace(/\s+/g, " ");

describe("a CPI event's panel", () => {
  it("gives the level in percent, the change in bp, and no weights", () => {
    const t = text(event());
    expect(t).toContain("+0.27%");
    expect(t).toContain("+1.20 bp");
    expect(t).not.toMatch(/Σp|Weight/);
  });

  it("states the end-of-ladder limitation", () => {
    expect(text(event())).toContain("A result past either end of the strikes counts as that end, so E understates extreme outcomes.");
    const fed = definitionText({ unit: "bp", label: "the expected rate change", ladder: null });
    expect(fed).not.toContain("strikes");
  });

  it("says changes are more reliable than the level, and that their direction is less certain", () => {
    const t = text(event());
    expect(t).toContain("Changes in E are more reliable than its level");
    expect(t).toContain("a day’s change is a median 0.012 points off, and the level 0.033");
    expect(t).toContain("Their direction is less certain.");
  });

  it("marks its terms, as the cards do: each once, with the text around them unchanged", () => {
    const marks = (e: EventAnalysis) => [...renderToStaticMarkup(<EventPanel event={e} />).matchAll(/<span data-term=""[^>]*><button[^>]*>([^<]*)</g)].map((m) => m[1]);
    // Since v0.20.1 the CPI value links its own glossary entry, as the Fed's does.
    expect(marks(event())).toEqual(["expected monthly CPI change", "bp"]);
    expect(marks(event({ ladder: null, label: "the expected rate change" }))).toEqual(["expected rate change", "bp"]);
    expect(text(event())).toContain("Changes are in basis points: 1 bp is 0.01 percentage points. Changes compare with the hourly value");
  });

  it("says why an event is left out, and still lists its prices", () => {
    const t = text(event({ ladder: { excluded: "It has only 4 strikes (the levels Kalshi takes bets on), and an expected value needs at least 5.", chances: null }, current: null }));
    expect(t).toContain("Left out of the study");
    expect(t).toContain("only 4 strikes");
    expect(t).toContain("Above 0.2%");
  });

  it("says what a settled event reported", () => {
    expect(text(event({ phase: "settled", decided: { ticker: "KXCPI-26NOV-T0.2", label: "0.3%" } }))).toContain("Event settled: Kalshi counted the monthly CPI change as 0.3%");
  });

  it("leaves a Fed decision’s level in bp", () => {
    expect(formatLevel({ unit: "bp", ladder: null }, -12.34)).toBe("−12.3 bp");
    expect(formatLevel({ unit: "bp", ladder: { excluded: null, chances: null } }, null)).toBe("—");
  });

  it("draws one labeled bar per reported number", () => {
    const html = renderToStaticMarkup(<ReportedChances chances={[{ label: "0.2%", p: 0.25 }, { label: "0.3%", p: 0.5 }]} />);
    expect(plainText(html).replace(/\s+/g, " ")).toMatch(/0\.2% ?25\.0%.*0\.3% ?50\.0%/);
  });
});
