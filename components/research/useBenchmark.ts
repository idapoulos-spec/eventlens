"use client";

// The Research panel's benchmark: SPY from the server to start with, others loaded from
// /api/benchmark when picked. Loaded benchmarks stay in memory for the analysis, so switching
// back to one costs no request. On the demo's pages (DemoContext) they come from its own files.

import { useEffect, useRef, useState } from "react";
import { BENCHMARK_END_PARAM, BENCHMARK_FROZEN_PARAM } from "@/lib/history/window";
import {
  BENCHMARK_API_PATH,
  BENCHMARK_SYMBOL_PARAM,
  DEFAULT_BENCHMARK,
  type BenchmarkErrorResponse,
} from "@/lib/market-data/benchmark-series";
import type { BenchmarkSeries } from "@/lib/market-data/types";
import { fail, ok, type Result } from "@/lib/result";
import { useDemo } from "../demo/DemoContext";

export interface BenchmarkChoice {
  symbol: string;
  /** Full name, when known (e.g. from a picked search result). */
  name: string | null;
}

export type BenchmarkStatus =
  | { state: "ready" }
  /** `retryAt`: waiting to try again at this time (ms since 1970), after a failure that may pass. */
  | { state: "loading"; choice: BenchmarkChoice; retryAt?: number }
  | { state: "error"; choice: BenchmarkChoice; message: string };

const OFFLINE = "Couldn't reach the server. Check your connection and try again.";
const UNAVAILABLE = "Benchmark prices couldn't be loaded. Please try again shortly.";

/**
 * Loads one benchmark, for the research window ending at `end` if given (a closed market's
 * close, or with `frozen`, a frozen link's as-of time), else the latest bars. Resolves to null
 * if `signal` aborts (another benchmark was picked); never rejects.
 */
export async function fetchBenchmark(
  symbol: string,
  { end = null, frozen = false, signal }: { end?: number | null; frozen?: boolean; signal?: AbortSignal } = {},
): Promise<Result<BenchmarkSeries> | null> {
  const query = new URLSearchParams({ [BENCHMARK_SYMBOL_PARAM]: symbol });
  if (end !== null) query.set(BENCHMARK_END_PARAM, String(end));
  if (end !== null && frozen) query.set(BENCHMARK_FROZEN_PARAM, "1");
  try {
    const res = await fetch(`${BENCHMARK_API_PATH}?${query}`, { signal });
    const body = (await res.json().catch(() => null)) as Partial<BenchmarkSeries & BenchmarkErrorResponse> | null;
    if (signal?.aborted) return null;
    if (res.ok && Array.isArray(body?.hourly) && Array.isArray(body?.daily)) return ok(body as BenchmarkSeries);
    return fail(body?.error?.code ?? "unavailable", body?.error?.message ?? UNAVAILABLE);
  } catch {
    return signal?.aborted ? null : fail("offline", OFFLINE);
  }
}

// A failed load is tried again before an error shows: once after a moment if Twelve Data was slow,
// unreachable, or failed, and once when its next minute starts if the minute's requests were used up
// (trying sooner only wastes them: turned-away requests count toward the limit). So a load that keeps
// failing costs at most two more tries, 2 credits each. The retries run in the browser: the page's own
// load has no time left for them on the server (app/page.tsx, maxDuration).
const QUICK_RETRY_MS = 2_000;
const QUICK_RETRY = new Set(["timeout", "unavailable", "upstream", "offline"]);
const BUSY_RETRY = "rate_limited";

/** Whether a failure may pass on its own, so it's worth another try. */
export const mayRetry = (code: string) => QUICK_RETRY.has(code) || code === BUSY_RETRY;

/** How long to wait before trying again after this failure (ms), or null once it's been retried, or can't pass. */
export function retryDelay(code: string, tried: ReadonlySet<string>, now: number): number | null {
  if (code === BUSY_RETRY) return tried.has("busy") ? null : 60_000 - (now % 60_000) + 2_000;
  return QUICK_RETRY.has(code) && !tried.has("quick") ? QUICK_RETRY_MS : null;
}

/** Resolves after `ms`, or at once if `signal` aborts. */
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
  });

/**
 * fetchBenchmark, with the retries above. `failed` starts it as if that failure had just happened
 * (the server's own load), so the first request waits its turn.
 */
export async function loadBenchmark(
  symbol: string,
  { failed = null, onWait, ...options }: Parameters<typeof fetchBenchmark>[1] & { failed?: string | null; onWait?: (retryAt: number) => void } = {},
): Promise<Result<BenchmarkSeries> | null> {
  const tried = new Set<string>();
  let code = failed;
  for (;;) {
    if (code !== null) {
      const wait = retryDelay(code, tried, Date.now())!;
      tried.add(code === BUSY_RETRY ? "busy" : "quick");
      onWait?.(Date.now() + wait);
      await pause(wait, options.signal);
      if (options.signal?.aborted) return null;
    }
    const result = await fetchBenchmark(symbol, options);
    if (!result || result.ok || retryDelay(result.error.code, tried, Date.now()) === null) return result;
    code = result.error.code;
  }
}

export interface Benchmark {
  /** The benchmark in use. */
  active: BenchmarkChoice;
  /** Its prices, or null if it has none (it failed to load, or is the stock itself). */
  series: BenchmarkSeries | null;
  status: BenchmarkStatus;
  /** Switch to a benchmark, loading it first unless it's loaded or `skipLoad` (e.g. it's the stock itself). */
  choose: (choice: BenchmarkChoice, options?: { skipLoad?: boolean }) => void;
}

/**
 * @param initial the first benchmark (`first`) as the server loaded it, or null if it didn't.
 * @param end where Research's window ends, if that's a closed market's close (or, with `frozen`,
 * a frozen link's as-of time) rather than now.
 * @param first the benchmark Research starts with: the default, or a link's.
 */
export function useBenchmark(
  initial: Result<BenchmarkSeries> | null,
  end: number | null = null,
  { first = DEFAULT_BENCHMARK, frozen = false }: { first?: BenchmarkChoice; frozen?: boolean } = {},
): Benchmark {
  const demo = useDemo();
  const [active, setActive] = useState<BenchmarkChoice>(demo?.benchmarks.find((b) => b.symbol === first.symbol) ?? first);
  const [loaded, setLoaded] = useState<Record<string, BenchmarkSeries>>(() =>
    initial?.ok ? { [initial.data.symbol]: initial.data } : {},
  );
  // The server's own load failed in a way that may pass: try again before showing an error (below).
  const retryFirst = initial && !initial.ok && mayRetry(initial.error.code) ? initial.error.code : null;
  const [status, setStatus] = useState<BenchmarkStatus>(() =>
    !initial || initial.ok ? { state: "ready" } : retryFirst ? { state: "loading", choice: first } : { state: "error", choice: first, message: initial.error.message },
  );
  // The request in flight, if any. A ref, so a second pick of the same symbol in the same
  // event (a picked result, then Enter) doesn't start another request.
  const pending = useRef<{ symbol: string; controller: AbortController } | null>(null);

  /** Loads a benchmark and switches to it, unless another is picked first. */
  async function load(choice: BenchmarkChoice, failed: string | null = null) {
    const controller = new AbortController();
    pending.current = { symbol: choice.symbol, controller };
    setStatus({ state: "loading", choice });
    const result = demo
      ? await demo.loadBenchmark(choice.symbol).then((r) => (controller.signal.aborted ? null : r))
      : await loadBenchmark(choice.symbol, {
          end,
          frozen,
          signal: controller.signal,
          failed,
          onWait: (retryAt) => setStatus({ state: "loading", choice, retryAt }),
        });
    if (!result) return;
    pending.current = null;
    if (result.ok) {
      setLoaded((l) => ({ ...l, [choice.symbol]: result.data }));
      setActive(choice);
      setStatus({ state: "ready" });
    } else {
      setStatus({ state: "error", choice, message: result.error.message });
    }
  }

  // Runs once; React's Strict Mode (next dev) runs it, stops it, and runs it again.
  const retry = useRef(load);
  useEffect(() => {
    if (retryFirst) void retry.current(first, retryFirst);
    return () => {
      pending.current?.controller.abort();
      pending.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the first load is retried
  }, []);

  function choose(choice: BenchmarkChoice, { skipLoad = false } = {}) {
    if (pending.current?.symbol === choice.symbol) return;
    pending.current?.controller.abort();
    pending.current = null;
    if (skipLoad || loaded[choice.symbol]) {
      setActive(choice);
      setStatus({ state: "ready" });
      return;
    }
    void load(choice);
  }

  return { active, series: loaded[active.symbol] ?? null, status, choose };
}
