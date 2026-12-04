// How a benchmark that fails to load is tried again before the page shows an error: how long it waits,
// how many times, and which failures aren't worth another try.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadBenchmark, mayRetry, retryDelay } from "./useBenchmark";

const NOW = Date.UTC(2026, 11, 4, 15, 20, 45);
const series = { symbol: "SPY", hourly: [], daily: [], fetchedAt: NOW };

/** A server that answers with these error codes in turn, then with the benchmark. Returns when each request came (s). */
function server(...codes: string[]) {
  const at: number[] = [];
  vi.stubGlobal("fetch", async () => {
    at.push((Date.now() - NOW) / 1000);
    const code = codes.shift();
    if (code === "offline") throw new TypeError("Failed to fetch");
    return code ? Response.json({ error: { code, message: `failed: ${code}` } }, { status: 503 }) : Response.json(series);
  });
  return at;
}

async function settle<T>(load: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return load;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a benchmark that fails to load", () => {
  it("is tried again after 2 seconds when Twelve Data was slow or failed", async () => {
    for (const code of ["timeout", "unavailable", "upstream", "offline"]) {
      vi.setSystemTime(NOW);
      const at = server(code);
      expect((await settle(loadBenchmark("SPY")))?.ok, code).toBe(true);
      expect(at).toEqual([0, 2]);
    }
  });

  it("waits for the next minute when this one's requests are used up, and says until when", async () => {
    const at = server("rate_limited");
    const onWait = vi.fn();
    expect((await settle(loadBenchmark("SPY", { onWait })))?.ok).toBe(true);
    expect(at).toEqual([0, 17]);
    expect(onWait).toHaveBeenCalledWith(Date.UTC(2026, 11, 4, 15, 21, 2));
  });

  it("gives the error after at most two more tries", async () => {
    const at = server("timeout", "rate_limited", "timeout", "timeout");
    expect(await settle(loadBenchmark("SPY"))).toMatchObject({ ok: false, error: { code: "timeout" } });
    expect(at).toHaveLength(3);
  });

  it("isn't tried again when trying can't help", async () => {
    for (const code of ["not_found", "plan", "auth", "missing_key"]) {
      const at = server(code);
      expect(await settle(loadBenchmark("XX"))).toMatchObject({ ok: false, error: { code } });
      expect(at).toHaveLength(1);
      expect(mayRetry(code)).toBe(false);
    }
  });

  it("waits its turn first when the server's own load is what failed", async () => {
    const at = server();
    expect((await settle(loadBenchmark("SPY", { failed: "timeout" })))?.ok).toBe(true);
    expect(at).toEqual([2]);
    const again = server("timeout", "timeout");
    vi.setSystemTime(NOW);
    expect(await settle(loadBenchmark("SPY", { failed: "timeout" }))).toMatchObject({ ok: false });
    expect(again).toEqual([2]);
  });

  it("stops waiting when another benchmark is picked", async () => {
    const at = server("rate_limited");
    const controller = new AbortController();
    const load = loadBenchmark("SPY", { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(1_000);
    controller.abort();
    expect(await settle(load)).toBeNull();
    expect(at).toHaveLength(1);
  });

  it("is retried once for each kind of failure", () => {
    expect(retryDelay("timeout", new Set(), NOW)).toBe(2_000);
    expect(retryDelay("timeout", new Set(["quick"]), NOW)).toBeNull();
    expect(retryDelay("rate_limited", new Set(["quick"]), NOW)).toBe(17_000);
    expect(retryDelay("rate_limited", new Set(["busy"]), NOW)).toBeNull();
  });
});
