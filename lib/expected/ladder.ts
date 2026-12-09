// The expected value of an event whose markets are a ladder ("CPI above 0.2%", "above 0.3%", …).
// The outcomes aren't exclusive, so the Fed decisions' average (engine.ts) doesn't apply. Each market
// says how likely the number is to be above its strike, and the expected value adds those up:
//
//   E = lowest strike + Σ (gap to the next strike × chance of being above this one)
//
// The top strike's gap is one tick. A result past either end counts as that end, so E understates
// extreme outcomes; a series can instead give each end one more step (EndSteps), as the jobs
// ladder does. Each market's chance comes from engine.ts, quote rules and all. Pure.

import { estimate, Outcome, type ExpectedMark, type ExpectedMissing, type OutcomeState } from "./engine";
import { nonIncreasing } from "./isotonic";
import type { EventMapping, MappedOutcome, OutcomeContract, UnmappedOutcome, UnmappedReason } from "./mapping";

// ---- Reading the strikes ----

/** A ladder market's contract text. Kalshi left `floor_strike` out before December 2022. */
export type LadderContract = OutcomeContract & { floor_strike?: number | null; strike_type?: string | null };

const NUMBER = "(-?\\d+(?:\\.\\d+)?)";
const LABEL = new RegExp(`^Above ${NUMBER}%$`);
const STATED = new RegExp(`\\b(?:more than|above) ${NUMBER}(?: percent)?%`, "i");

const stated = (text: string | null | undefined) => {
  const m = text ? STATED.exec(text) : null;
  return m ? Number(m[1]) : null;
};

/** One market's strike, or why it has none: its YES label, confirmed by at least one other source and contradicted by none. */
export function mapRung(contract: LadderContract): { ok: true; outcome: MappedOutcome } | { ok: false; outcome: UnmappedOutcome } {
  const label = contract.yes_sub_title ?? null;
  const fail = (reason: UnmappedReason) => ({ ok: false as const, outcome: { ticker: contract.ticker, label, reason } });
  const m = label ? LABEL.exec(label) : null;
  if (!label || !m) return fail("label_unreadable");
  const value = Number(m[1]);
  if (contract.strike_type && contract.strike_type !== "greater") return fail("strike_unreadable");
  const strike = contract.floor_strike ?? null;
  const title = stated(contract.title);
  const rules = stated(contract.rules_primary);
  if (strike !== null && strike !== value) return fail("strike_disagrees");
  if (title !== null && title !== value) return fail("title_contradicts");
  if (rules !== null && rules !== value) return fail("rules_contradict");
  if (strike === null && title === null && rules === null) return fail("unconfirmed_without_strike");
  const suffix = /-T(-?\d+(?:\.\d+)?)$/.exec(contract.ticker);
  return {
    ok: true,
    outcome: {
      ticker: contract.ticker,
      label,
      value,
      mappedBy: strike !== null ? "strike_and_label" : "label_title_rules",
      suffix: suffix && Number(suffix[1]) === value ? "agrees" : "irregular",
    },
  };
}

/** Reads one market's strike: mapRung for CPI, or a series' own reader. */
export type RungReader<C extends LadderContract = LadderContract> = (contract: C) => ReturnType<typeof mapRung>;

/** Every strike of an event, lowest first; empty, with the reasons, if any market's can't be read or two share one. */
export function mapLadder<C extends LadderContract>(contracts: C[], read: RungReader<C> = mapRung): EventMapping {
  if (contracts.length === 0) return { outcomes: [], unmapped: [], problem: "no_outcomes" };
  const mapped: MappedOutcome[] = [];
  const unmapped: UnmappedOutcome[] = [];
  for (const c of contracts) {
    const r = read(c);
    if (r.ok) mapped.push(r.outcome);
    else unmapped.push(r.outcome);
  }
  for (const o of mapped) {
    if (mapped.some((x) => x !== o && x.value === o.value)) unmapped.push({ ticker: o.ticker, label: o.label, reason: "duplicate_value" });
  }
  return { outcomes: unmapped.length > 0 ? [] : mapped.sort((a, b) => a.value - b.value), unmapped, problem: null };
}

// ---- The expected value ----

/** A higher strike's chance may pass the one below it by this much (bid/ask noise) before the hour is out of order. */
export const ORDER_TOLERANCE = 0.05;
/** The mirror of engine.ts's rule 4: a silent strike counts as certain if it was last at least this likely. */
export const STALE_MIN = 0.95;

/** One strike's chance at a mark. "4_one": no usable quote, last at 95¢ or more. */
export type RungState = OutcomeState | { p: 1; rule: "4_one" };

/**
 * Why a ladder has no expected value at a mark. "too_few_strikes": its ends are measured by a gap, and
 * one strike has none. "no_quote": no open strike had a usable quote, for a series whose rules say
 * that hour has no value (the jobs ladder's, added on 2026-12-07).
 */
export type LadderMissing = ExpectedMissing | "out_of_order" | "too_few_strikes" | "no_quote";

/** How far past the lowest and highest strikes the ladder's last steps reach. */
export interface EndStep {
  below: number;
  above: number;
}

/**
 * The steps past each end, from the open strikes (lowest first), or null when there aren't enough
 * strikes to measure them. Without one, a result past either end counts as that end (CPI's rule).
 */
export type EndSteps = (strikes: number[]) => EndStep | null;

/** As an ExpectedMark, with each open strike's chance, lowest strike first. `sumP` is null: a ladder's chances don't add up to 1. */
export interface LadderMark extends Omit<ExpectedMark, "missing"> {
  missing: LadderMissing | null;
}

/** A silent strike (engine.ts calls it stale) that was last near certain counts as certain. */
export function nearCertain(outcome: Outcome, t: number, state: OutcomeState): RungState {
  if (state.rule !== "stale_quote") return state;
  const last = outcome.lastUsableAt(t);
  return typeof last === "number" && last >= STALE_MIN ? { p: 1, rule: "4_one" } : state;
}

/** Whether every open strike's chance comes from the rules for a strike without a usable quote (0 or 1), not from a quote. */
export const noQuote = (states: RungState[]) => states.every((s) => s.rule === "4_zero" || s.rule === "4_one");

/** Whether some strike's chance is above the next lower strike's by more than ORDER_TOLERANCE. */
export const outOfOrder = (p: number[]) => p.some((v, i) => i > 0 && v > p[i - 1] + ORDER_TOLERANCE + 1e-9);

/**
 * E from the open strikes (lowest first) and each one's chance. Strikes more than a tick apart count
 * as if the ones between them were on a straight line. With `ends`, each end gets one more step: a
 * strike that far below the lowest that the result is certain to be above, and one that far above
 * the highest that it's certain not to be.
 */
export function ladderValue(strikes: number[], p: number[], tick: number, ends?: EndStep): number {
  if (ends) return ladderValue([strikes[0] - ends.below, ...strikes, strikes[strikes.length - 1] + ends.above], [1, ...p, 0], tick);
  return strikes.reduce((sum, s, i) => {
    if (i === strikes.length - 1) return sum + tick * p[i];
    const gap = strikes[i + 1] - s;
    const between = Math.round(gap / tick) - 1;
    return sum + gap * p[i] + ((p[i + 1] - p[i]) * tick * between) / 2;
  }, strikes[0]);
}

/** Replaces an out-of-order hour's chances with ordered ones (isotonic.ts); without it, the hour has no E. */
export type Repair = (p: number[], open: Outcome[], t: number) => number[];

/**
 * E from the open strikes' states (lowest strike first), or why there's none. With `needsQuote`, an
 * hour when no open strike has a usable quote has none either.
 */
export function combineLadder(open: Outcome[], states: RungState[], tick: number, t: number, repair?: Repair, ends?: EndSteps, needsQuote = false): Omit<LadderMark, "t"> {
  const openSet = open.map((o) => o.history.ticker);
  const step = ends?.(open.map((o) => o.history.value));
  if (step === null) return { value: null, sumP: null, openSet, p: null, missing: "too_few_strikes" };
  const reasons = states.filter((s) => s.p === null).map((s) => s.rule as ExpectedMissing);
  if (reasons.length > 0) {
    return { value: null, sumP: null, openSet, p: null, missing: reasons.includes("coverage") ? "coverage" : reasons[0] };
  }
  let p = states.map((s) => s.p!);
  if (needsQuote && noQuote(states)) return { value: null, sumP: null, openSet, p, missing: "no_quote" };
  if (outOfOrder(p)) {
    if (!repair) return { value: null, sumP: null, openSet, p, missing: "out_of_order" };
    p = repair(p, open, t);
  }
  return { value: ladderValue(open.map((o) => o.history.value), p, tick, step), sumP: null, openSet, p, missing: null };
}

/** The strikes open at t, lowest first. */
export const openRungs = (outcomes: Outcome[], t: number) =>
  outcomes.filter((o) => o.history.openTime <= t && t < o.history.closeTime).sort((a, b) => a.history.value - b.history.value);

/** E at each mark, from each strike's history (its `value` is the strike): missing from the first close on, as for a Fed decision. */
export function ladderAt(outcomes: Outcome[], marks: number[], tick: number, repair?: Repair, ends?: EndSteps, needsQuote = false): LadderMark[] {
  const firstClose = Math.min(...outcomes.map((o) => o.history.closeTime));
  const none = (t: number, missing: LadderMissing): LadderMark => ({ t, value: null, sumP: null, openSet: [], p: null, missing });
  return marks.map((t) => {
    if (t >= firstClose) return none(t, "after_close");
    const open = openRungs(outcomes, t);
    if (open.length === 0) return none(t, "not_open");
    return { t, ...combineLadder(open, open.map((o) => nearCertain(o, t, o.at(t))), tick, t, repair, ends, needsQuote) };
  });
}

// ---- An event, as the page shows it ----

/** The strikes' live books, in dollars. */
type Books = Map<string, { bid: number | null; ask: number | null }>;

/** E from the live books at `t`, by the same rules as at the marks (analysis.ts's currentExpected, for a ladder). */
export function currentLadder(
  outcomes: Outcome[],
  books: Books,
  t: number,
  tick: number,
  ends?: EndSteps,
  needsQuote = false,
): { now: Omit<LadderMark, "p">; states: Map<string, RungState> } {
  const states = new Map<string, RungState>();
  const none = (missing: LadderMissing) => ({ now: { t, value: null, sumP: null, openSet: [], missing }, states });
  if (t >= Math.min(...outcomes.map((o) => o.history.closeTime))) return none("after_close");
  const open = openRungs(outcomes, t);
  if (open.length === 0) return none("not_open");
  for (const o of open) {
    const book = books.get(o.history.ticker);
    const e = estimate(book?.bid ?? null, book?.ask ?? null);
    states.set(o.history.ticker, e.p !== null ? { p: e.p, rule: e.rule } : nearCertain(o, t, o.silent(o.lastUsableAt(t))));
  }
  const { value, sumP, openSet, missing } = combineLadder(open, open.map((o) => states.get(o.history.ticker)!), tick, t, undefined, ends, needsQuote);
  return { now: { t, value, sumP, openSet, missing }, states };
}

/**
 * The chance of each reported number, lowest first: the drop in the chances from one strike to the
 * next. A number at or below the lowest strike, or above the highest, is one entry at that end.
 * Neighbors out of order by a few cents are averaged first, so no chance is negative. With strikes a
 * tick apart (CPI), each entry between them is one number; a series with wider gaps names each range
 * with `between` (the strike below it, and the strike that tops it).
 */
export function reportedChances(
  strikes: number[],
  p: number[],
  text: (strike: number) => string,
  between: (below: number, upTo: number) => string = (_, upTo) => text(upTo),
): { label: string; p: number }[] {
  const above = nonIncreasing(p);
  return [1, ...above].map((chance, i) => ({
    label: i === 0 ? `${text(strikes[0])} or less` : i === strikes.length ? `Above ${text(strikes[i - 1])}` : between(strikes[i - 1], strikes[i]),
    p: chance - (above[i] ?? 0),
  }));
}
