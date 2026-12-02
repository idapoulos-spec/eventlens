import { describe, expect, it } from "vitest";
import type { StockBar } from "@/lib/market-data/types";
import { checkBars } from "./checks";
import { signalList } from "./results";

const MIN = 60 * 1000;
// Monday 2026-01-05 and Tuesday 2026-01-06; 9:30 New York (EST) is 14:30 UTC.
const DAYS = [Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 6)];
const bar = (t: number, close: number): StockBar => ({ t, open: close, high: close, low: close, close, volume: 1 });

/** A session's 30-minute bars closing 10:00…`lastHour`:00 New York, and its daily bar. */
function session(day: number, lastHour: number, price = 100): { half: StockBar[]; daily: StockBar } {
  const half: StockBar[] = [];
  for (let c = day + 15 * 60 * MIN; c <= day + (lastHour + 5) * 60 * MIN; c += 30 * MIN) half.push(bar(c, price));
  return { half, daily: bar(day, price) };
}

function bars(sessions: { half: StockBar[]; daily: StockBar }[]) {
  return { halfHourly: sessions.flatMap((s) => s.half), daily: sessions.map((s) => s.daily) };
}

describe("the real run's data checks", () => {
  it("passes full sessions, an early close included", () => {
    const spy = bars([session(DAYS[0], 16), session(DAYS[1], 13)]);
    const nvda = bars([session(DAYS[0], 16, 50), session(DAYS[1], 13, 50)]);
    expect(checkBars("SPY", { SPY: spy, NVDA: nvda }, "2026-01-05", "2026-01-06")).toEqual([]);
  });

  it("names a missing bar, a missing daily bar, a benchmark session that ends oddly, and a jump: by symbol and date", () => {
    const spy = bars([session(DAYS[0], 16), session(DAYS[1], 15)]);
    const gappy = session(DAYS[0], 16);
    gappy.half.splice(5, 1);
    const jumpy = session(DAYS[0], 16);
    jumpy.half[8] = bar(jumpy.half[8].t, 150);
    const problems = checkBars(
      "SPY",
      {
        SPY: spy,
        GAPPY: { halfHourly: gappy.half, daily: [gappy.daily, session(DAYS[1], 16).daily] },
        NODAILY: { halfHourly: session(DAYS[0], 16).half, daily: [] },
        JUMPY: bars([jumpy, session(DAYS[1], 16)]),
      },
      "2026-01-05",
      "2026-01-06",
    );
    expect(problems).toContainEqual({ symbol: "SPY", kind: "benchmark_session", date: "2026-01-06" });
    expect(problems).toContainEqual({ symbol: "GAPPY", kind: "missing_bars", date: "2026-01-05" });
    expect(problems).toContainEqual({ symbol: "NODAILY", kind: "missing_daily", date: "2026-01-05" });
    expect(problems).toContainEqual({ symbol: "JUMPY", kind: "jump", date: "2026-01-05" });
    // A problem carries no price.
    expect(JSON.stringify(problems)).not.toMatch(/\b(100|150)\b/);
  });
});

describe("the per-signal list", () => {
  it("is date and hour, event, ticker, lean, and hit or miss: no number in it", () => {
    const t = Date.UTC(2025, 8, 17, 18); // 14:00 New York (EDT)
    const list = signalList([
      { t, meeting: "KXFEDDECISION-25SEP", hour: "x", ticker: "TLT", direction: 1, returns: [0.0123, -0.004] },
      { t, meeting: "KXFEDDECISION-25SEP", hour: "x", ticker: "JPM", direction: -1, returns: [0, null] },
    ]);
    expect(list).toEqual([
      { date: "2025-09-17 14:00", event: "KXFEDDECISION-25SEP", ticker: "JPM", lean: "Sell", hit1: false, hit5: null },
      { date: "2025-09-17 14:00", event: "KXFEDDECISION-25SEP", ticker: "TLT", lean: "Buy", hit1: true, hit5: false },
    ]);
    for (const s of list) for (const v of Object.values(s)) expect(typeof v === "number").toBe(false);
  });
});
