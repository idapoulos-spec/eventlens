import { describe, expect, it } from "vitest";
import type { StockBar } from "@/lib/market-data/types";
import { checkBars, confirmGaps, officialSession } from "./checks";
import { signalList } from "./results";

const MIN = 60 * 1000;
const bar = (t: number, close: number): StockBar => ({ t, open: close, high: close, low: close, close, volume: 1 });

function bars(sessions: { half: StockBar[]; daily: StockBar }[]) {
  return { halfHourly: sessions.flatMap((s) => s.half), daily: sessions.map((s) => s.daily) };
}

describe("the real run's data checks (amended 2026-12-01)", () => {
  // 2024-07-03 is an NYSE early close (1 PM); 2024-07-02 a full session.
  const FULL = Date.UTC(2024, 6, 2);
  const EARLY = Date.UTC(2024, 6, 3);
  // In July New York is on EDT: 10:00 is 14:00 UTC.
  const edt = (day: number, lastHour: number, price = 100, extra: number[] = []) => {
    const half: StockBar[] = [];
    for (let c = day + 14 * 60 * MIN; c <= day + (lastHour + 4) * 60 * MIN; c += 30 * MIN) half.push(bar(c, price));
    for (const h of extra) half.push(bar(day + (h + 4) * 60 * MIN, price));
    return { half: half.sort((a, b) => a.t - b.t), daily: bar(day, price) };
  };

  it("passes full sessions and an early close complete to 13:00, keeping its later prints", () => {
    // Twelve Data's early closes carry a 13:30 print, and sometimes a 16:00 one.
    const spy = bars([edt(FULL, 16), edt(EARLY, 13, 100, [13.5, 16])]);
    const nvda = bars([edt(FULL, 16, 50), edt(EARLY, 13, 50, [13.5])]);
    expect(checkBars("SPY", { SPY: spy, NVDA: nvda }, "2024-07-02", "2024-07-03")).toEqual({ problems: [], gaps: [] });
  });

  it("lists a missing half hour as a gap, by symbol, date, and time, with no price", () => {
    const spy = edt(FULL, 16);
    spy.half.splice(2, 1);
    const check = checkBars("SPY", { SPY: bars([spy, edt(EARLY, 13)]) }, "2024-07-02", "2024-07-03");
    expect(check).toEqual({ problems: [], gaps: [{ symbol: "SPY", date: "2024-07-02", time: "11:00" }] });
  });

  it("stops on a missing daily bar or a jump over 40%; an early close with afternoon prints passes", () => {
    const jumpy = edt(FULL, 16);
    jumpy.half[8] = bar(jumpy.half[8].t, 150);
    const check = checkBars(
      "SPY",
      {
        SPY: bars([edt(FULL, 16), edt(EARLY, 16)]),
        NODAILY: { halfHourly: [...edt(FULL, 16).half, ...edt(EARLY, 13).half], daily: [] },
        JUMPY: bars([jumpy, edt(EARLY, 13)]),
      },
      "2024-07-02",
      "2024-07-03",
    );
    // SPY's early close carries every half hour to 16:00, as Twelve Data's 2023-07-03 does: no problem, no gap.
    expect(check.problems.filter((p) => p.symbol === "SPY")).toEqual([]);
    expect(check.gaps).toEqual([]);
    expect(check.problems).toContainEqual({ symbol: "NODAILY", kind: "missing_daily", date: "2024-07-02" });
    expect(check.problems).toContainEqual({ symbol: "JUMPY", kind: "jump", date: "2024-07-02" });
    expect(JSON.stringify(check)).not.toMatch(/\b(100|150)\b/);
  });

  it("passes a gap only if a second fetch has exactly the same gaps", () => {
    const gap = { symbol: "SPY", date: "2023-03-22", time: "11:00" };
    expect(confirmGaps([gap], [gap])).toEqual([]);
    expect(confirmGaps([gap], [])).toEqual([{ symbol: "SPY", kind: "fetches_disagree", date: "2023-03-22" }]);
    expect(confirmGaps([], [{ ...gap, time: "11:30" }])).toEqual([{ symbol: "SPY", kind: "fetches_disagree", date: "2023-03-22" }]);
  });

  it("leaves bars after 13:00 on an early close out of entry and exit prices only", () => {
    const early = edt(EARLY, 13, 100, [13.5, 16]).half;
    const full = edt(FULL, 16).half;
    const kept = officialSession([...full, ...early]);
    expect(kept.length).toBe(full.length + 7);
    expect(kept.at(-1)!.t).toBe(EARLY + 17 * 60 * MIN);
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
