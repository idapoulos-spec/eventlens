// The bottom line for a monthly jobs event: its own subject, size step, and limits, in the same plain
// language as every other summary. Every scenario of an event runs with the jobs variable.

import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { eventVariable } from "@/lib/expected/variable";
import { analysisScenarios } from "./scenarios";
import { bottomLine } from "./summary";
import { bannedIn, cardText, gradeLevel, longest, ODDS, summaryText } from "./test-helpers";
import { markTerms } from "./Term";

const jobs = eventVariable({ unit: "thousand jobs", label: "the expected monthly jobs number", ladder: { kind: "payrolls", excluded: null, chances: null } });
const scenarios = analysisScenarios().flatMap(({ name, input }) =>
  input && input.variable.kind !== "probability" ? [{ name, summary: bottomLine({ ...input, variable: jobs, signalTested: false }), fed: bottomLine(input) }] : [],
);

describe("a jobs event's bottom line", () => {
  it("covers the event scenarios", () => expect(scenarios.length).toBeGreaterThan(50));

  it("names the expected jobs number, and never the Fed or CPI", () => {
    for (const { name, summary } of scenarios) {
      expect(summary.question, name).toContain("the expected monthly jobs number");
      const text = summaryText(summary);
      expect(text, name).not.toMatch(/expected rate change|Fed\b|CPI|25.basis|\bbp\b/);
    }
  });

  it("quotes sizes for a rise of 10,000 jobs", () => {
    const sized = scenarios.filter(({ summary }) => summaryText(summary).includes("10,000"));
    expect(sized.length).toBeGreaterThan(0);
    expect(summaryText(sized[0].summary)).toContain("a rise of 10,000 jobs in the expected monthly jobs number");
  });

  it("mutes the signal, as for every market but a Fed decision", () => {
    for (const { name, summary } of scenarios) expect(summary.signal, name).toBeNull();
  });

  it("always says its rating hasn’t been simulated for jobs reports, and a Fed event’s never does", () => {
    const note = "The evidence rating hasn’t been checked by simulation for jobs reports.";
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
      expect(terms, name).toContain("expected monthly jobs number");
      expect(terms, name).not.toContain("expected rate change");
    }
  });
});
