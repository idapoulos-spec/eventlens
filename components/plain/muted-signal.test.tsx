// The muted signal: on every market that isn't a Fed decision, the card says the signal isn't available
// and nothing else about it, and the rest of the card reads exactly as it would with one.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { isFedDecision } from "@/lib/expected/series";
import { sectionText } from "@/lib/report/model";
import { caveatsSection } from "../report/analysisReport";
import { bottomLineSection } from "../report/bottomLineReport";
import { BottomLineCard } from "./BottomLineCard";
import { analysisScenarios, signalScenarios } from "./scenarios";
import { SIGNAL_DISCLAIMER, SIGNAL_TITLE } from "./signal";
import { bottomLine } from "./summary";
import { plainText } from "./test-helpers";

const TEXT = "Signal: not available for this market. It has only been tested on Fed decisions.";
const NOT_ADVICE = "Not financial advice; markets can move for reasons this tool doesn’t measure.";
const scenarios = [...analysisScenarios(), ...signalScenarios()].flatMap(({ name, summary, input }) => (input ? [{ name, summary, input }] : []));

describe("isFedDecision", () => {
  it("is true for Fed decision events and markets, legacy tickers included", () => {
    for (const t of ["KXFEDDECISION-26DEC", "KXFEDDECISION-26DEC-H0", "FEDDECISION-23MAY", "FEDDECISION-24JAN31-C25"]) expect(isFedDecision(t), t).toBe(true);
  });
  it("is false for everything else, other rate and CPI markets included", () => {
    for (const t of ["KXFED-26DEC-T3.50", "KXCPI-26NOV", "KXCPI-26NOV-T0.3", "KXRECSSNBER-26", "KXFEDDECISIONS-26", ""]) expect(isFedDecision(t), t).toBe(false);
  });
});

describe("the muted signal", () => {
  it("replaces the signal and leaves every other part of the summary alone", () => {
    for (const { name, input, summary } of scenarios) {
      const muted = bottomLine({ ...input, signalTested: false });
      expect(muted.signal, name).toBeNull();
      expect(muted.mutedSignal, name).toEqual({ text: TEXT, disclaimer: NOT_ADVICE });
      const rest = (s: typeof muted) => ({ ...s, signal: null, mutedSignal: null, derived: null });
      expect(rest(muted), name).toEqual(rest(summary));
    }
  });

  it("is off unless the market says otherwise", () => {
    const { input } = scenarios[0];
    for (const signalTested of [undefined, true]) {
      const s = bottomLine({ ...input, signalTested });
      expect(s.mutedSignal).toBeUndefined();
      expect(s.signal).not.toBeNull();
    }
  });

  it("shows only its text and the disclaimer on the card", () => {
    for (const { name, input } of scenarios) {
      const html = renderToStaticMarkup(<BottomLineCard summary={bottomLine({ ...input, signalTested: false })} />);
      const panel = new RegExp(`<div role="group" aria-label="${SIGNAL_TITLE}"[\\s\\S]*?</div>`).exec(html)![0];
      expect(plainText(panel).replace(/\s+/g, " ").trim(), name).toBe(`${TEXT}${NOT_ADVICE}`);
      expect(plainText(html), name).not.toMatch(/Leans (Buy|Sell)|No signal|Hold: no signal|Track record/);
    }
  });

  it("reads the same in a report, whose caveats no longer point at a signal", () => {
    const report = sectionText(bottomLineSection(bottomLine({ ...scenarios[0].input, signalTested: false }), { method: true }));
    expect(report).toContain(TEXT);
    expect(report).toContain(NOT_ADVICE);
    expect(report).not.toContain(SIGNAL_DISCLAIMER);
    expect(sectionText(caveatsSection([], { muted: true }))).not.toMatch(/signal/i);
    expect(sectionText(caveatsSection([], { muted: true }))).toContain("not a prediction or financial advice");
    expect(sectionText(caveatsSection([]))).toContain("The experimental signal above");
  });
});
