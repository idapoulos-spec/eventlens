import "server-only";

import { readStore, storeOn } from "@/lib/history/store";
import { readKalshiRuns } from "./check";
import { STALE_AFTER_MS } from "./window";

// When the Kalshi collector last finished a successful run, for the "Kalshi data last updated" line
// in the real app's footer (the demo never reads the store). Read as the app (eventlens_app) through
// readStore, so without DATABASE_URL, or while the read fails, there's no line and the page is as
// before. Kept in this server's memory for a few minutes so page views don't each cost a query; a
// failed read keeps the last value and is tried again after a minute. Never throws.

/** How long a read is used before it's made again. */
export const UPDATED_FRESH_MS = 5 * 60_000;
/** After a failed read, how long to wait before trying again. */
export const UPDATED_RETRY_MS = 60_000;

export interface KalshiDataUpdated {
  /** When the last successful Kalshi run finished (ms). */
  at: number;
  /** Whether that's longer ago than the health check allows (STALE_AFTER_MS). */
  stale: boolean;
}

interface Cached {
  at: number | null;
  freshUntil: number;
  retryAt: number;
  pending: Promise<void> | null;
}

const empty = (): Cached => ({ at: null, freshUntil: 0, retryAt: 0, pending: null });
let cache = empty();

/** Forgets the last read: for tests. */
export function resetKalshiDataUpdated(): void {
  cache = empty();
}

async function lookUp(entry: Cached): Promise<void> {
  const runs = await readStore("Kalshi data last updated", (sql) => readKalshiRuns(sql));
  const now = Date.now();
  if (runs === null) {
    entry.retryAt = now + UPDATED_RETRY_MS;
    return;
  }
  entry.at = runs.lastOk?.finishedAt ?? null;
  entry.freshUntil = now + UPDATED_FRESH_MS;
  entry.retryAt = 0;
}

/** When stored Kalshi data was last updated, or null without a store, a successful run, or a read that worked. */
export async function kalshiDataUpdated(): Promise<KalshiDataUpdated | null> {
  if (!storeOn()) return null;
  const entry = cache;
  const now = Date.now();
  if (now >= entry.freshUntil && now >= entry.retryAt) {
    entry.pending ??= lookUp(entry).finally(() => {
      entry.pending = null;
    });
    await entry.pending;
  }
  return entry.at === null ? null : { at: entry.at, stale: Date.now() - entry.at > STALE_AFTER_MS };
}
