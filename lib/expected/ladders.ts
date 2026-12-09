// Each ladder's rules as the app applies them: how its strikes are read, what an hour is worth, which
// events are studied, and how its numbers read. CPI's are in docs/prereg/kxcpi-rules.md and the jobs
// ladder's in docs/prereg/kxpayrolls-rules.md, each fixed before any stock data was loaded for it. Pure.

import { coverageExclusion, coverageOf, CPI_TICK_BP, cpiText, listedExclusion, mapCpi, reportedNumber } from "./cpi";
import { reportedChances, type EndSteps, type LadderContract } from "./ladder";
import type { EventMapping } from "./mapping";
import {
  mapPayrolls,
  PAYROLLS_CHOICES,
  PAYROLLS_TICK,
  payrollsChances,
  payrollsCoverageExclusion,
  payrollsListedExclusion,
  payrollsReported,
  repeatEndGaps,
  type PayrollsContract,
} from "./payrolls";
import type { LadderKind } from "./series";

/** A settled strike: its value in the series' unit, its result, and the number Kalshi settled on, if it says. */
export interface SettledStrike {
  value: number;
  result: string | null;
  expiration?: string | null;
}

export interface LadderRules {
  /** Every strike in the series' unit, lowest first; empty, with the reasons, if any can't be read. */
  map(contracts: LadderContract[]): EventMapping;
  /** The step reported numbers come in, in the series' unit. */
  tick: number;
  /** One more step past each end (the jobs ladder); without it, a result past an end counts as that end. */
  ends?: EndSteps;
  /** An hour when no open strike has a usable quote has no value (the jobs ladder, added on 2026-12-07). */
  needsQuote: boolean;
  /** Why an event is left out before any of its history is read, or null. */
  listedExclusion(event: string, strikes: number): string | null;
  /** Why an event with these hourly marks is left out for too little coverage, or null. */
  coverageExclusion(marks: { t: number; value: number | null }[], opened: number, end: number): string | null;
  /** The number a settled event reported, in words; null until every strike has settled. */
  reported(strikes: SettledStrike[]): string | null;
  /** The chance of each number (or range) it could report, from the open strikes and their chances. */
  chances(strikes: number[], p: number[]): { label: string; p: number }[];
}

export const LADDERS: Record<LadderKind, LadderRules> = {
  cpi: {
    map: mapCpi,
    tick: CPI_TICK_BP,
    needsQuote: false,
    listedExclusion,
    coverageExclusion: (marks, opened, end) => coverageExclusion(coverageOf(marks, opened, end)),
    reported: reportedNumber,
    chances: (strikes, p) => reportedChances(strikes, p, cpiText),
  },
  payrolls: {
    map: (contracts) => mapPayrolls(contracts as PayrollsContract[]),
    tick: PAYROLLS_TICK,
    ends: repeatEndGaps,
    needsQuote: PAYROLLS_CHOICES.noQuote,
    listedExclusion: payrollsListedExclusion,
    coverageExclusion: payrollsCoverageExclusion,
    reported: payrollsReported,
    chances: payrollsChances,
  },
};
