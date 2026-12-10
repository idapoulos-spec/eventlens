// How long the Kalshi collector may go without a successful run, or without fresh data for a
// watched market, before the health check calls it stale (db/README.md, "Collector health").
//
// The collector is scheduled every 6 hours, but GitHub has dropped about half of those runs since
// November 2026 and starts the rest 1 to 3 hours late: gaps between runs reached 24 to 29 hours on
// Dec 1–4, 2026, with every run succeeding. 36 hours stays clear of that and still means five or six
// slots in a row produced no good run. Research meanwhile fetches anything newer than the store live.

export const HOUR_MS = 60 * 60 * 1000;

export const STALE_AFTER_HOURS = 36;
export const STALE_AFTER_MS = STALE_AFTER_HOURS * HOUR_MS;

/** The window a manual run may ask for instead, in hours. */
export const WINDOW_HOURS_MIN = 1;
export const WINDOW_HOURS_MAX = 168;

/** A window in hours from a command-line or workflow input: empty means the default. */
export function parseWindowHours(text: string | undefined): { ok: true; ms: number } | { ok: false; message: string } {
  const trimmed = text?.trim() ?? "";
  if (trimmed === "") return { ok: true, ms: STALE_AFTER_MS };
  const hours = Number(trimmed);
  if (!/^\d+(\.\d+)?$/.test(trimmed) || hours < WINDOW_HOURS_MIN || hours > WINDOW_HOURS_MAX) {
    return { ok: false, message: `The window must be a number of hours from ${WINDOW_HOURS_MIN} to ${WINDOW_HOURS_MAX}.` };
  }
  return { ok: true, ms: hours * HOUR_MS };
}
