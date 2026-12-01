// The replay's meeting periods: each Fed decision event is the "front meeting" from the previous
// decision until its own. Pure, so the inventory, the replay, and the tests share it.

import { DISPLAY_TIME_ZONE } from "@/lib/format";
import { timeZoneOffsetMs } from "@/lib/market-data/session";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * FOMC meetings are at most about 8 weeks apart; two stored decisions further apart than this
 * have a meeting between them that isn't stored, so the later one wasn't the front meeting.
 */
export const MAX_MEETING_GAP_MS = 70 * DAY_MS;

export interface FedEvent {
  ticker: string;
  /** The first outcome's close (lib/expected/load.ts firstCloseOf): E isn't defined from then on. */
  decision: number;
}

export interface MeetingPeriod {
  event: string;
  /** The previous stored decision (ms): the period holds as-of times in [from, to). */
  from: number;
  /** This event's decision (ms). */
  to: number;
  previous: string;
}

export interface Periods {
  periods: MeetingPeriod[];
  /** Events that start no period: the first one stored (its previous meeting isn't), or one after a gap. */
  skipped: { event: string; reason: "first" | "gap" }[];
}

/** Each event's period, from the previous stored decision, oldest first. */
export function meetingPeriods(events: readonly FedEvent[]): Periods {
  const sorted = [...events].sort((a, b) => a.decision - b.decision);
  const periods: MeetingPeriod[] = [];
  const skipped: Periods["skipped"] = [];
  sorted.forEach((e, i) => {
    const prev = i > 0 ? sorted[i - 1] : null;
    if (!prev) skipped.push({ event: e.ticker, reason: "first" });
    else if (e.decision - prev.decision > MAX_MEETING_GAP_MS) skipped.push({ event: e.ticker, reason: "gap" });
    else periods.push({ event: e.ticker, from: prev.decision, to: e.decision, previous: prev.ticker });
  });
  return { periods, skipped };
}

/** The period whose front meeting a decision made at `asOf` reads, or null. */
export function periodAt(periods: readonly MeetingPeriod[], asOf: number): MeetingPeriod | null {
  return periods.find((p) => p.from <= asOf && asOf < p.to) ?? null;
}

/** `hour`:00 New York time on the trading date stamped `utcMidnight` (a daily bar's time). */
export function newYorkHour(utcMidnight: number, hour: number): number {
  const guess = utcMidnight + hour * HOUR_MS;
  // Trading hours are never near a DST switch, so one offset correction is exact.
  return guess - timeZoneOffsetMs(guess, DISPLAY_TIME_ZONE);
}
