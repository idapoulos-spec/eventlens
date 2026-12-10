// Checks that the Kalshi collector is still filling the data store (db/README.md, "Collector health").
//
//   pnpm exec tsx --env-file-if-exists=.env.local --conditions=react-server scripts/check-collector.ts [--window-hours 36]
//
// Reads DATABASE_URL, the app's connection (eventlens_app, SELECT only): `.env.local` locally, a
// secret of the `health` environment in GitHub Actions. Prints the report, which holds tickers,
// counts, run ids, and times only: Actions logs are public. In Actions it also writes the report to
// the run's summary and sets the step outputs `status` (fresh, stale, or unknown) and `report`
// (Markdown) for the job that keeps the "Collector stale" issue. Exits 0 once it has a result,
// whatever the result (that job fails the run), and 2 on a bad argument.

import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { describeError } from "@/lib/collect/kalshi/collect";
import { assess, readCollectorHealth } from "@/lib/collector-health/check";
import { buildReport, type CheckResult } from "@/lib/collector-health/report";
import { parseWindowHours } from "@/lib/collector-health/window";
import { getAppSql } from "@/lib/store/db";

const log = (line: string) => console.log(`[collector-health] ${line}`);

/** Pauses before each retry: Neon may be waking up, and the app's queries give up after 2.5 s. */
const RETRY_DELAYS_MS = [5_000, 20_000];

// Anything thrown outside the reads could name the host: print the error's name only.
process.on("uncaughtException", (err) => {
  console.error(`[collector-health] failed: ${describeError(err)}`);
  process.exit(1);
});

async function check(windowMs: number): Promise<CheckResult> {
  const sql = getAppSql();
  if (!sql) {
    return { status: "unknown", checkedAt: Date.now(), windowMs, problem: "DATABASE_URL isn't set, so the store couldn't be read." };
  }
  const errors: string[] = [];
  for (let attempt = 0; ; attempt++) {
    try {
      const assessment = assess(await readCollectorHealth(sql, { now: Date.now(), windowMs }));
      return { status: assessment.status, assessment };
    } catch (err) {
      // A connection error can name the host, and a Postgres error can quote rows: the name and code only.
      errors.push(describeError(err));
      if (attempt >= RETRY_DELAYS_MS.length) break;
      log(`read failed (${errors.at(-1)}); trying again in ${RETRY_DELAYS_MS[attempt] / 1000} s`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
  return {
    status: "unknown",
    checkedAt: Date.now(),
    windowMs,
    problem: `The store couldn't be read after ${errors.length} tries (${[...new Set(errors)].join("; ")}).`,
  };
}

/** A step output, in the multiline form with a delimiter the value doesn't contain. */
function setOutput(file: string, name: string, value: string): void {
  let delimiter: string;
  do delimiter = `EOF_${randomUUID()}`;
  while (value.includes(delimiter));
  appendFileSync(file, `${name}<<${delimiter}\n${value}\n${delimiter}\n`);
}

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { "window-hours": { type: "string", default: "" } } });
  const window = parseWindowHours(values["window-hours"]);
  if (!window.ok) {
    console.error(`[collector-health] ${window.message}`);
    return 2;
  }

  const report = buildReport(await check(window.ms));
  log(report.headline);
  for (const item of report.items) log(item);

  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, `${report.markdown}\n`);
  const output = process.env.GITHUB_OUTPUT;
  if (output) {
    setOutput(output, "status", report.status);
    setOutput(output, "report", report.markdown);
  }
  return 0;
}

main()
  .catch((err: unknown) => {
    console.error(`[collector-health] failed: ${describeError(err)}`);
    return 1;
  })
  .then((code) => {
    process.exitCode = code;
  });
