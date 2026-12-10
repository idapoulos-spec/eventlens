import { describe, expect, it } from "vitest";
import type { Assessment, ItemAssessment, RunInfo } from "./check";
import { ago, buildReport, LISTED_TICKERS, safeRunError } from "./report";
import { HOUR_MS, parseWindowHours, STALE_AFTER_MS } from "./window";

const MINUTE = 60_000;
const DAY = 24 * HOUR_MS;
// Thursday, Dec 10, 2026, 9:47 AM New York.
const NOW = Date.UTC(2026, 11, 10, 14, 47);

const okRun = (id: number, finishedAt: number): RunInfo => ({ id, status: "ok", startedAt: finishedAt - 2 * MINUTE, finishedAt, error: null });

function assessment(over: Partial<Assessment> = {}): Assessment {
  const lastOk = okRun(180, NOW - 3 * HOUR_MS);
  return { status: "fresh", checkedAt: NOW, windowMs: STALE_AFTER_MS, runs: { latest: lastOk, lastOk }, runCurrent: true, items: [], ...over };
}

const item = (over: Partial<ItemAssessment>): ItemAssessment => ({
  kind: "kalshi_series",
  key: "KXFEDDECISION",
  addedAt: NOW - 100 * DAY,
  markets: 14,
  due: 9,
  behind: [],
  state: "current",
  ...over,
});

describe("buildReport", () => {
  it("says the collector is current, with the last run and each watched item", () => {
    const report = buildReport({
      status: "fresh",
      assessment: assessment({
        items: [
          item({}),
          item({ key: "KXCPI", due: 1, markets: 30 }),
          item({ key: "KXPAYROLLS", due: 0, markets: 46, state: "nothing open" }),
          item({ key: "KXNEWSERIES", due: 0, markets: 0, addedAt: NOW - 2 * HOUR_MS, state: "new" }),
        ],
      }),
    });
    expect(report.status).toBe("fresh");
    expect(report.headline).toBe("Collector current. Checked Dec 10, 2026, 9:47 AM EST; window 36 h.");
    expect(report.items).toEqual([
      "✓ Last successful run: #180, finished Dec 10, 2026, 6:47 AM EST (3 h ago).",
      "✓ KXFEDDECISION: 9 due markets current.",
      "✓ KXCPI: 1 due market current.",
      "✓ KXPAYROLLS: nothing open (46 markets stored).",
      "· KXNEWSERIES: added Dec 10, 2026, 7:47 AM EST, not collected yet.",
    ]);
    expect(report.markdown).toBe(
      [
        "**Collector current. Checked Dec 10, 2026, 9:47 AM EST; window 36 h.**",
        "",
        ...report.items.map((i) => `- ${i}`),
        "",
        "A due market is one that's open, or closed within the window, so its stored candles should reach the window's start. " +
          'See the Collect Kalshi workflow\'s recent runs in Actions, and "Collector health" in db/README.md.',
      ].join("\n"),
    );
  });

  it("names what's stale: an old last run, the latest run's own error, and the markets behind", () => {
    const behind = Array.from({ length: LISTED_TICKERS + 2 }, (_, i) => `KXFEDDECISION-27JAN-H${i}`);
    const report = buildReport({
      status: "stale",
      assessment: assessment({
        status: "stale",
        runCurrent: false,
        runs: {
          lastOk: okRun(171, NOW - 44 * HOUR_MS),
          latest: { id: 174, status: "partial", startedAt: NOW - 7 * HOUR_MS, finishedAt: NOW - 7 * HOUR_MS + 3 * MINUTE, error: "3 windows failed; 0 series with gaps" },
        },
        items: [
          item({ due: 14, behind, state: "behind" }),
          item({ kind: "kalshi_event", key: "KXCPI-26DEC", due: 1, markets: 1, behind: ["KXCPI-26DEC-T0.3"], state: "behind" }),
          item({ kind: "kalshi_market", key: "KXPAYROLLS-26DEC-T50", due: 0, markets: 0, addedAt: NOW - 40 * DAY, state: "no markets" }),
        ],
      }),
    });
    expect(report.headline).toBe("Collector stale. Checked Dec 10, 2026, 9:47 AM EST; window 36 h.");
    expect(report.items).toEqual([
      "✗ Last successful run: #171, finished Dec 8, 2026, 1:47 PM EST (44 h ago).",
      "· Latest run: #174, partial, finished Dec 10, 2026, 2:50 AM EST (6 h ago): 3 windows failed; 0 series with gaps.",
      `✗ KXFEDDECISION: 12 of 14 due markets behind: ${behind.slice(0, LISTED_TICKERS).join(", ")}, and 2 more.`,
      "✗ event KXCPI-26DEC: 1 of 1 due market behind: KXCPI-26DEC-T0.3.",
      "✗ market KXPAYROLLS-26DEC-T50: no markets stored, though it was added Oct 31, 2026, 10:47 AM EDT.",
    ]);
  });

  it("describes a run in progress and the lack of any successful run", () => {
    const report = buildReport({
      status: "stale",
      assessment: assessment({
        status: "stale",
        runCurrent: false,
        runs: { lastOk: null, latest: { id: 3, status: "running", startedAt: NOW - 20 * MINUTE, finishedAt: null, error: null } },
      }),
    });
    expect(report.items).toEqual([
      "✗ No successful run on record.",
      "· Latest run: #3, running since Dec 10, 2026, 9:27 AM EST (20 min ago).",
      "· No Kalshi item is active on the watchlist.",
    ]);
  });

  it("says when it couldn't check, in the words it was given", () => {
    const report = buildReport({ status: "unknown", checkedAt: NOW, windowMs: 1.5 * HOUR_MS, problem: "The store couldn't be read after 3 tries (NeonDbError)." });
    expect(report.status).toBe("unknown");
    expect(report.headline).toBe("Couldn't check the collector. Checked Dec 10, 2026, 9:47 AM EST; window 1.5 h.");
    expect(report.items).toEqual(["✗ The store couldn't be read after 3 tries (NeonDbError)."]);
    expect(report.markdown.split("\n").at(-1)).toBe('See this Collector health run\'s log in Actions, and "Collector health" in db/README.md.');
  });

  it("never shows a run's error that could hold a URL, a login, or a long message", () => {
    // Built in pieces so no connection-string scanner mistakes it for a real one.
    const url = ["postgresql", "://eventlens_app:", "not-a-password", "@db.example.test/neondb"].join("");
    for (const error of [`Unexpected error: ${url}`, "sent to someone@example.test", "https://api.example.test/x", "x".repeat(201)]) {
      const report = buildReport({
        status: "stale",
        assessment: assessment({ status: "stale", runCurrent: false, runs: { lastOk: null, latest: { id: 9, status: "failed", startedAt: NOW - HOUR_MS, finishedAt: NOW - HOUR_MS, error } } }),
      });
      expect(report.items[1]).toBe("· Latest run: #9, failed, finished Dec 10, 2026, 8:47 AM EST (1 h ago): (details withheld).");
      expect(report.markdown).not.toMatch(/:\/\/|@|password|postgres/i);
    }
  });
});

describe("safeRunError", () => {
  it("keeps the collector's fixed wording and drops empty values", () => {
    expect(safeRunError("Market discovery failed: timeout")).toBe("Market discovery failed: timeout");
    expect(safeRunError("Unexpected error: TypeError, Postgres 23505, constraint kalshi_candles_pkey")).toBe(
      "Unexpected error: TypeError, Postgres 23505, constraint kalshi_candles_pkey",
    );
    expect(safeRunError(null)).toBeNull();
    expect(safeRunError("  ")).toBeNull();
  });
});

describe("ago", () => {
  it("counts minutes, then hours, then days", () => {
    expect(ago(NOW, NOW)).toBe("0 min ago");
    expect(ago(NOW + MINUTE, NOW)).toBe("0 min ago");
    expect(ago(NOW - 59 * MINUTE, NOW)).toBe("59 min ago");
    expect(ago(NOW - 60 * MINUTE, NOW)).toBe("1 h ago");
    expect(ago(NOW - 71.9 * HOUR_MS, NOW)).toBe("71 h ago");
    expect(ago(NOW - 72 * HOUR_MS, NOW)).toBe("3 days ago");
  });
});

describe("parseWindowHours", () => {
  it("defaults to 36 hours and takes 1 to 168", () => {
    expect(parseWindowHours(undefined)).toEqual({ ok: true, ms: STALE_AFTER_MS });
    expect(parseWindowHours(" ")).toEqual({ ok: true, ms: 36 * HOUR_MS });
    expect(parseWindowHours("1")).toEqual({ ok: true, ms: HOUR_MS });
    expect(parseWindowHours(" 1.5 ")).toEqual({ ok: true, ms: 1.5 * HOUR_MS });
    expect(parseWindowHours("168")).toEqual({ ok: true, ms: 168 * HOUR_MS });
    for (const bad of ["0.5", "169", "-2", "abc", "1e2", "12h", "Infinity"]) {
      expect(parseWindowHours(bad), bad).toEqual({ ok: false, message: "The window must be a number of hours from 1 to 168." });
    }
  });
});
