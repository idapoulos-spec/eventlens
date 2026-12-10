"use client";

// The demo's benchmark field: its two made-up funds in a list, in place of the stock search, which
// would ask the server.

import { useId } from "react";
import type { Benchmark } from "../research/useBenchmark";
import type { DemoMode } from "./DemoContext";

export function DemoBenchmarkField({ benchmark, demo }: { benchmark: Benchmark; demo: DemoMode }) {
  const id = useId();
  const { active, status } = benchmark;
  const picked = status.state === "ready" ? active.symbol : status.choice.symbol;
  return (
    <div className="max-w-md">
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-ink-secondary">
        Benchmark
      </label>
      <select
        id={id}
        value={picked}
        onChange={(e) => {
          const choice = demo.benchmarks.find((b) => b.symbol === e.target.value);
          if (choice) benchmark.choose({ symbol: choice.symbol, name: choice.name });
        }}
        className="h-10 w-full rounded-lg border border-border bg-surface-raised px-3 text-base text-ink focus:border-series-kalshi focus:outline-none sm:w-auto sm:text-sm"
      >
        {demo.benchmarks.map((b) => (
          <option key={b.symbol} value={b.symbol}>
            {b.symbol} · {b.name}
          </option>
        ))}
      </select>
      <p role="status" className="mt-1.5 text-xs text-ink-secondary">
        {status.state === "loading" ? (
          <>Loading {status.choice.symbol}…</>
        ) : status.state === "error" ? (
          <span className="text-down">
            Couldn’t load {status.choice.symbol}: {status.message} Still using {active.symbol}.
          </span>
        ) : (
          <>
            Using <span className="font-mono text-ink">{active.symbol}</span>
            {active.name && ` · ${active.name}`}. The demo offers its two made-up funds.
          </>
        )}
      </p>
    </div>
  );
}
