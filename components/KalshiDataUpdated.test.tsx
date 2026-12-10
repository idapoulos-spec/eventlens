import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { kalshiDataUpdated } from "@/lib/collector-health/updated";
import { KalshiDataUpdated } from "./KalshiDataUpdated";

vi.mock("@/lib/collector-health/updated", () => ({ kalshiDataUpdated: vi.fn() }));
const updated = vi.mocked(kalshiDataUpdated);

afterEach(() => updated.mockReset());

// Thursday, Dec 10, 2026, 3:16 AM New York.
const AT = Date.UTC(2026, 11, 10, 8, 16);

describe("KalshiDataUpdated", () => {
  it("says when the collector last stored Kalshi data, in New York time", async () => {
    updated.mockResolvedValue({ at: AT, stale: false });
    expect(renderToStaticMarkup(await KalshiDataUpdated())).toBe(
      '<p class="mt-1 text-xs text-ink-muted">Kalshi data last updated: <time dateTime="2026-12-10T08:16:00.000Z">Dec 10, 2026, 3:16 AM EST</time></p>',
    );
  });

  it("adds a note when that's longer ago than the health check allows", async () => {
    updated.mockResolvedValue({ at: AT, stale: true });
    expect(renderToStaticMarkup(await KalshiDataUpdated())).toContain(
      "Dec 10, 2026, 3:16 AM EST</time> · older than usual; the collector may be behind</p>",
    );
  });

  it("shows nothing without a store, a successful run, or a read that worked", async () => {
    updated.mockResolvedValue(null);
    expect(await KalshiDataUpdated()).toBeNull();
  });
});
