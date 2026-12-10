import { kalshiDataUpdated } from "@/lib/collector-health/updated";
import { formatDateTime } from "@/lib/format";

/**
 * "Kalshi data last updated: …", when the collector last finished a successful run, for the real
 * app's footer; with a note when that's longer ago than the health check allows. Nothing without a
 * data store, or while it can't be read. The demo never renders it: it doesn't read the store.
 */
export async function KalshiDataUpdated() {
  const updated = await kalshiDataUpdated();
  if (!updated) return null;
  return (
    <p className="mt-1 text-xs text-ink-muted">
      Kalshi data last updated: <time dateTime={new Date(updated.at).toISOString()}>{formatDateTime(updated.at, { withYear: true })}</time>
      {updated.stale && " · older than usual; the collector may be behind"}
    </p>
  );
}
