// Kalshi series whose events EventLens can analyze as a whole: one expected value from every
// outcome's probability. Each series has an outcome mapper (mapping.ts) and its units. Pure, so
// the page, the form, and search share it, on the server and in the browser.

/** The ladders EventLens values (ladder.ts), each with its own rules (ladders.ts). */
export type LadderKind = "cpi" | "payrolls";

export interface ExpectedSeries {
  /** The series ticker as Kalshi names it today. */
  series: string;
  /** Event tickers of this series, including legacy ones from before Kalshi's KX prefix. */
  events: RegExp;
  /** The expected value's unit, e.g. "bp". */
  unit: string;
  /** What the expected value is, in a sentence: "the expected rate change". */
  label: string;
  /**
   * The markets are a ladder ("above 0.2%") rather than exclusive outcomes, so ladder.ts values them.
   * Its numbers are kept in `unit` (hundredths of a point) and shown as a percentage.
   */
  ladder?: true;
  /**
   * Which ladder's rules and words apply (ladders.ts) when it isn't CPI's, the first ladder: the jobs
   * ladder's numbers are in thousands of jobs.
   */
  ladderKind?: Exclude<LadderKind, "cpi">;
}

/**
 * Fed rate decisions: one event per FOMC meeting, e.g. KXFEDDECISION-26OCT, or a legacy
 * FEDDECISION-23MAY or FEDDECISION-24JAN31. A market ticker always adds an outcome suffix
 * (…-H25), so it never matches.
 */
export const FED_DECISION: ExpectedSeries = {
  series: "KXFEDDECISION",
  events: /^(KX)?FEDDECISION-\d{2}[A-Z]{3}(\d{2})?$/,
  unit: "bp",
  label: "the expected rate change",
};

/** Monthly CPI: one event per month's report, e.g. KXCPI-26NOV, or a legacy CPI-24OCT. Markets add a strike (…-T0.3). */
export const CPI_MONTHLY: ExpectedSeries = {
  series: "KXCPI",
  events: /^(KX)?CPI-\d{2}[A-Z]{3}$/,
  unit: "bp",
  label: "the expected monthly CPI change",
  ladder: true,
};

/**
 * The monthly jobs report: one event per month's report, e.g. KXPAYROLLS-26DEC, or a legacy
 * PAYROLLS-24MAR or PROLLS-23JUN (and PROLLS-23DECB). Kalshi lists them all under KXPAYROLLS.
 * Markets add a strike (…-T50000). KXPROLLS, another series of exclusive ranges, doesn't match.
 */
export const PAYROLLS_MONTHLY: ExpectedSeries = {
  series: "KXPAYROLLS",
  events: /^(?:(?:KX)?PAYROLLS-\d{2}[A-Z]{3}|PROLLS-\d{2}[A-Z]{3}B?)$/,
  unit: "thousand jobs",
  label: "the expected monthly jobs number",
  ladder: true,
  ladderKind: "payrolls",
};

const SERIES: ExpectedSeries[] = [FED_DECISION, CPI_MONTHLY, PAYROLLS_MONTHLY];

/** Which ladder a series is, or null for exclusive outcomes (a Fed decision). */
export const ladderKindOf = (series: ExpectedSeries): LadderKind | null => (series.ladder ? (series.ladderKind ?? "cpi") : null);

/**
 * A Fed decision event or one of its markets, legacy tickers included. The experimental signal has
 * only been tested on these, so every other ticker gets a muted signal panel.
 */
export const isFedDecision = (ticker: string) => /^(KX)?FEDDECISION-/.test(ticker);

/** The series whose events this ticker names, or null if it isn't a supported event ticker. */
export function supportedEvent(ticker: string): ExpectedSeries | null {
  return SERIES.find((s) => s.events.test(ticker)) ?? null;
}
