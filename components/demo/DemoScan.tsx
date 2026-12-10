"use client";

// The demo's scan: the real scan runner and results, run in the browser on the made-up data the
// scan's routes would answer (scanSource.ts), never on a request.

import { useState } from "react";
import { DEMO_NOW, DEMO_SCAN } from "@/lib/demo/scenarios";
import type { ScanCandidate } from "@/lib/scan/types";
import { ScanResults } from "../scan/ScanPage";
import { ScanRun } from "../scan/scanRunner";
import { Card } from "../ui";
import { DEMO_SCAN_SOURCE } from "./scanSource";

const BUTTON = "h-10 rounded-lg bg-ink px-4 text-sm font-medium text-page transition hover:opacity-90";

export function DemoScan({ candidates }: { candidates: ScanCandidate[] }) {
  const [run, setRun] = useState<ScanRun | null>(null);

  function start() {
    run?.dispose();
    setRun(new ScanRun({ stock: DEMO_SCAN.stock, choice: DEMO_SCAN.window, resolution: DEMO_SCAN.resolution, candidates, asOf: DEMO_NOW, source: DEMO_SCAN_SOURCE }));
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={start} className={BUTTON}>
          {run ? "Run it again" : "Run the scan"}
        </button>
        <span className="text-xs text-ink-secondary">
          {DEMO_SCAN.stock} against {candidates.length} made-up markets and events, 90 days of hourly data. It runs in your browser, in a
          few seconds.
        </span>
      </div>
      {run ? (
        <ScanResults run={run} stock={DEMO_SCAN.stock} choice={DEMO_SCAN.window} resolution={DEMO_SCAN.resolution} candidates={candidates} asOf={DEMO_NOW} />
      ) : (
        <Card title="The candidates">
          <ul className="grid gap-1 text-sm text-ink-secondary">
            {candidates.map((c) => (
              <li key={c.ticker}>
                {c.title} <span className="font-mono text-xs text-ink-muted">{c.ticker}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
