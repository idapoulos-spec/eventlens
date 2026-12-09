// The bottom line for a monthly CPI event: its own subject, size step, and limits, in the same plain
// language as every other summary. Every scenario of an event runs with the CPI variable.

import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { eventVariable } from "@/lib/expected/variable";
import { analysisScenarios } from "./scenarios";
import { bottomLine } from "./summary";
import { bannedIn, cardText, gradeLevel, longest, ODDS, summaryText } from "./test-helpers";
import { markTerms } from "./Term";

const cpi = eventVariable({ unit: "bp", label: "the expected monthly CPI change", ladder: { excluded: null, chances: null } });
const scenarios = analysisScenarios().flatMap(({ name, input }) =>
  input && input.variable.kind !== "probability" ? [{ name, summary: bottomLine({ ...input, variable: cpi, signalTested: false }), fed: bottomLine(input) }] : [],
);

describe("a CPI event's bottom line", () => {
  it("covers the event scenarios", () => expect(scenarios.length).toBeGreaterThan(50));

  it("names the expected CPI change, and never the Fed", () => {
    for (const { name, summary } of scenarios) {
      expect(summary.question, name).toContain("the expected monthly CPI change");
      const text = summaryText(summary);
      expect(text, name).not.toMatch(/expected rate change|Fed\b|25.basis|25 bp/);
    }
  });

  it("quotes sizes for a 0.1-point rise", () => {
    const sized = scenarios.filter(({ summary }) => summaryText(summary).includes("0.1-percentage-point rise"));
    expect(sized.length).toBeGreaterThan(0);
    expect(summaryText(sized[0].summary)).toContain("the smallest step CPI is reported in");
  });

  it("always says its rating hasn’t been simulated for CPI, and a Fed event’s never does", () => {
    const note = "The evidence rating hasn’t been checked by simulation for CPI.";
    for (const { name, summary, fed } of scenarios) {
      expect(cardText(summary), name).toContain(note);
      expect(cardText(fed), name).not.toContain(note);
    }
  });

  it("stays in plain language", () => {
    for (const { name, summary } of scenarios) {
      const text = cardText(summary);
      expect(bannedIn(summaryText(summary)), name).toEqual([]);
      expect(text.match(ODDS), name).toBeNull();
      expect(longest(text).words, `${name}: ${longest(text).sentence}`).toBeLessThanOrEqual(25);
      expect(gradeLevel(text), name).toBeLessThanOrEqual(9);
    }
  });

  it("links its own glossary entry, not the Fed’s", () => {
    for (const { name, summary } of scenarios) {
      const html = renderToStaticMarkup(createElement(Fragment, null, markTerms([summary.question, summary.headline])));
      const terms = [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
      expect(terms, name).toContain("expected monthly CPI change");
      expect(terms, name).not.toContain("expected rate change");
    }
  });
});
