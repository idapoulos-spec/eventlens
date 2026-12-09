// When each CPI or jobs number comes out, so an event's expected value never includes it. Kalshi
// normally stops trading minutes before the release, but it has closed other economic events hours
// after theirs. All 67 KXCPI events listed by 2026-12-04 closed before 8:30 AM; of the 46 jobs events
// listed by 2026-12-07, only KXPAYROLLS-26JAN didn't (10:00 AM, after a release delayed to that morning). Pure.

import type { RawMarket } from "@/lib/kalshi/types";
import { timeZoneOffsetMs } from "@/lib/market-data/session";

const NEW_YORK = "America/New_York";
const MINUTE_MS = 60_000;

/** The markets, each closing no later than the release: what the page, Research, and scans read. */
export const beforeRelease = (markets: RawMarket[]): RawMarket[] =>
  markets.map((m) => {
    const close = m.close_time ? Date.parse(m.close_time) : NaN;
    return Number.isFinite(close) ? { ...m, close_time: new Date(closeBeforeRelease(m.event_ticker, close)).toISOString() } : m;
  });

/** BLS's CPI release dates (bls.gov/schedule/news_release/cpi.htm, read 2026-12-02), by event. Add each year's when BLS publishes them. */
const CPI_RELEASE_DATES: Record<string, string> = {
  "KXCPI-26NOV": "2026-12-10",
  "KXCPI-26DEC": "2027-01-13",
  "KXCPI-27JAN": "2027-02-11",
  "KXCPI-27FEB": "2027-03-10",
  "KXCPI-27MAR": "2027-04-13",
  "KXCPI-27APR": "2027-05-12",
  "KXCPI-27MAY": "2027-06-10",
  "KXCPI-27JUN": "2027-07-14",
  "KXCPI-27JUL": "2027-08-11",
  "KXCPI-27AUG": "2027-09-14",
  "KXCPI-27SEP": "2027-10-14",
  "KXCPI-27OCT": "2027-11-10",
  "KXCPI-27NOV": "2027-12-10",
};

/**
 * BLS's Employment Situation release dates, by event: read 2026-12-07 from bls.gov/schedule/news_release/empsit.htm,
 * which the 2027 calendar (bls.gov/schedule/2027/home.htm) and its August and September pages agree with.
 * Add each year's when BLS publishes them.
 */
const PAYROLLS_RELEASE_DATES: Record<string, string> = {
  "KXPAYROLLS-26DEC": "2027-01-08",
  "KXPAYROLLS-27JAN": "2027-02-05",
  "KXPAYROLLS-27FEB": "2027-03-05",
  "KXPAYROLLS-27MAR": "2027-04-02",
  "KXPAYROLLS-27APR": "2027-05-07",
  "KXPAYROLLS-27MAY": "2027-06-04",
  "KXPAYROLLS-27JUN": "2027-07-02",
  "KXPAYROLLS-27JUL": "2027-08-06",
  "KXPAYROLLS-27AUG": "2027-09-03",
  "KXPAYROLLS-27SEP": "2027-10-08",
  "KXPAYROLLS-27OCT": "2027-11-05",
  "KXPAYROLLS-27NOV": "2027-12-03",
};

/** 8:30 AM New York time on a date (its UTC midnight). */
function releaseOn(utcMidnight: number): number {
  const guess = utcMidnight + (8 * 60 + 30) * MINUTE_MS;
  // 8:30 AM is never near a DST switch, so one offset correction is exact.
  return guess - timeZoneOffsetMs(guess, NEW_YORK);
}

/**
 * When an event's market stops counting: its close, or the release if that's earlier. For an event
 * without a listed date, a close between 8:30 AM and noon counts as 8:30 that morning.
 */
export function closeBeforeRelease(event: string, close: number): number {
  const date = CPI_RELEASE_DATES[event] ?? PAYROLLS_RELEASE_DATES[event];
  if (date) return Math.min(close, releaseOn(Date.parse(date)));
  const local = close + timeZoneOffsetMs(close, NEW_YORK);
  const midnight = Math.floor(local / 86_400_000) * 86_400_000;
  const release = releaseOn(midnight);
  return close > release && local - midnight < 12 * 60 * MINUTE_MS ? release : close;
}
