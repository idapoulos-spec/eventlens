// The surprise study's inventory (docs/prereg/surprise-study.md), run before the pre-registration was
// committed: each event's release, its last valid hour before 8:30 AM, Kalshi's expected value there,
// the number reported, and the surprise. Kalshi data from the store only: no stock data, and no
// request to Twelve Data or Kalshi.
//
//   pnpm exec tsx --env-file-if-exists=.env.local --conditions=react-server scripts/surprise-inventory.ts
//
// Reads DATABASE_URL (the read-only app role). Exits 2 if any event's close, strikes, or reported
// number needs a decision before the pre-registration (close_off_morning, unreadable, not_settled,
// no_exact_number, reported_mismatch), or if the store lacks an event. Prints the per-event table, each
// series' counts against the minimum sample, and the surprises as a fixture for the null simulations.

import { neon } from "@neondatabase/serverless";
import { readStoredHistory, readStoredOutcomes } from "@/lib/expected/store";
import { beforeRelease } from "@/lib/expected/releases";
import type { LadderKind } from "@/lib/expected/series";
import { DISPLAY_TIME_ZONE } from "@/lib/format";
import { httpSql } from "@/lib/store/sql";
import { STUDY_EVENTS } from "@/lib/surprise/events";
import { eventSurprise, historyRange, type EventSurprise, type SurpriseProblem } from "@/lib/surprise/surprise";

const HOUR_MS = 60 * 60 * 1000;
/** Problems a person decides about before the pre-registration; the others (no valid mark, stale) are the rules' own. */
const ASK: SurpriseProblem[] = ["close_off_morning", "unreadable", "not_settled", "no_exact_number", "reported_mismatch"];
const MINIMUM = { events: 25, eachSign: 8, maxLeverage: 0.5 };

const NY = new Intl.DateTimeFormat("en-CA", { timeZone: DISPLAY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" });
const nyText = (t: number | null) => {
  if (t === null) return "—";
  const p = Object.fromEntries(NY.formatToParts(t).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.weekday} ${p.hour}:${p.minute}`;
};
const nyDate = (t: number) => nyText(t).slice(0, 10);

/** Good Friday (Western Easter − 2 days), when NYSE is closed although BLS may publish. */
function goodFriday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day) - 2 * 24 * HOUR_MS).toISOString().slice(0, 10);
}

const unit = (kind: LadderKind, v: number | null, digits = 2) =>
  v === null ? "—" : kind === "cpi" ? `${(v / 100).toFixed(digits + 1)}` : `${v.toFixed(digits)}`;

function summary(kind: LadderKind, rows: EventSurprise[]): { lines: string[]; met: boolean; xs: number[] } {
  const scored = rows.filter((r) => r.surprise !== null);
  const xs = scored.map((r) => r.surprise!);
  const n = xs.length;
  const mean = xs.reduce((a, v) => a + v, 0) / n;
  const sxx = xs.reduce((a, v) => a + (v - mean) ** 2, 0);
  const leverage = xs.map((x) => 1 / n + (x - mean) ** 2 / sxx);
  const maxLev = Math.max(...leverage);
  const pos = xs.filter((x) => x > 0).length;
  const neg = xs.filter((x) => x < 0).length;
  const sd = Math.sqrt(sxx / (n - 1));
  const problems = new Map<string, string[]>();
  for (const r of rows) if (r.problem) problems.set(r.problem, [...(problems.get(r.problem) ?? []), r.ticker]);
  const fallback = scored.filter((r) => r.release! - r.lastValid! > HOUR_MS);
  const met = n >= MINIMUM.events && pos >= MINIMUM.eachSign && neg >= MINIMUM.eachSign && maxLev <= MINIMUM.maxLeverage;
  const fmt = (v: number) => unit(kind, v, 3);
  const top = scored.map((r, i) => ({ r, h: leverage[i] })).sort((a, b) => b.h - a.h).slice(0, 3);
  return {
    met,
    xs,
    lines: [
      `${kind}: ${rows.length} events, ${n} with a surprise`,
      ...[...problems].map(([p, ts]) => `  ${p}: ${ts.length} (${ts.join(", ")})`),
      `  last valid hour before 8:00 AM (an earlier hour used): ${fallback.length}${fallback.length ? ` (${fallback.map((r) => `${r.ticker} ${((r.release! - r.lastValid!) / HOUR_MS).toFixed(1)} h before 8:30`).join("; ")})` : ""}`,
      `  reported number from Kalshi's expiration value: ${scored.filter((r) => r.reportedFrom === "expiration").length}; from the strikes: ${scored.filter((r) => r.reportedFrom === "strikes").length}`,
      `  surprises: ${pos} positive, ${neg} negative, ${n - pos - neg} zero; mean ${fmt(mean)}, sd ${fmt(sd)}, min ${fmt(Math.min(...xs))}, max ${fmt(Math.max(...xs))} (${kind === "cpi" ? "points" : "thousand jobs"})`,
      `  largest leverage ${maxLev.toFixed(3)}: ${top.map(({ r, h }) => `${r.ticker} ${h.toFixed(3)}`).join(", ")}`,
      `  minimum sample (≥ ${MINIMUM.events} events, ≥ ${MINIMUM.eachSign} each sign, leverage ≤ ${MINIMUM.maxLeverage}): ${met ? "met" : "MISSED"}`,
    ],
  };
}

async function main(): Promise<number> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.log("DATABASE_URL (the read-only app role) must be set in .env.local.");
    return 1;
  }
  const sql = httpSql(neon(url), { timeoutMs: 60_000 });
  const all: Record<LadderKind, EventSurprise[]> = { cpi: [], payrolls: [] };
  let missing = 0;
  for (const kind of ["cpi", "payrolls"] as const) {
    for (const ticker of STUDY_EVENTS[kind]) {
      const stored = await readStoredOutcomes(sql, ticker);
      if (stored.length === 0) {
        console.log(`${ticker}: not in the store`);
        missing++;
        continue;
      }
      const closes = beforeRelease(stored.map((o) => o.raw))
        .map((m) => (m.close_time ? Date.parse(m.close_time) : NaN))
        .filter(Number.isFinite);
      const range = historyRange(Math.min(...closes));
      const history = await readStoredHistory(sql, ticker, range);
      all[kind].push(eventSurprise(ticker, kind, stored, history));
    }
  }

  const goodFridays = new Set([2022, 2023, 2024, 2025, 2026].map(goodFriday));
  for (const kind of ["cpi", "payrolls"] as const) {
    console.log(`\n## ${kind === "cpi" ? "CPI (points)" : "Jobs (thousands)"}\n`);
    console.log("| Event | Release (New York) | Kalshi closed | Last valid hour | E | Reported | From | Surprise | Note |");
    console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const r of all[kind]) {
      const note = [r.problem ?? "", r.release !== null && goodFridays.has(nyDate(r.release)) ? "Good Friday: NYSE closed" : ""].filter(Boolean).join("; ");
      console.log(
        `| ${r.ticker} | ${nyText(r.release)} | ${r.close === null ? "—" : nyText(r.close).slice(15)} | ${r.lastValid === null ? "—" : nyText(r.lastValid).slice(5)} | ${unit(kind, r.expected, 3)} | ${unit(kind, r.reported, 1)} | ${r.reportedFrom ?? "—"} | ${unit(kind, r.surprise, 3)} | ${note} |`,
      );
    }
  }

  console.log("\n## Summary\n");
  const fixtures: string[] = [];
  let met = true;
  for (const kind of ["cpi", "payrolls"] as const) {
    const s = summary(kind, all[kind]);
    met &&= s.met;
    console.log(s.lines.join("\n"));
    fixtures.push(`  ${kind}: [${s.xs.map((x) => Number(x.toFixed(4))).join(", ")}],`);
  }
  console.log(`\n## Fixture (surprises in the series' unit, events in order)\n\n{\n${fixtures.join("\n")}\n}`);

  const ask = Object.values(all).flat().filter((r) => r.problem !== null && ASK.includes(r.problem));
  if (missing > 0 || ask.length > 0 || !met) {
    console.log(`\nSTOP: ${missing} events not stored, ${ask.length} need a decision (${ask.map((r) => `${r.ticker} ${r.problem}`).join(", ")}), minimum sample ${met ? "met" : "missed"}. Ask before the pre-registration.`);
    return 2;
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    // A driver message can name the host: print the error's name and code only.
    const code = (err as { code?: unknown } | null)?.code;
    console.error(`[surprise-inventory] failed: ${err instanceof Error ? err.name : "error"}${typeof code === "string" ? ` (${code})` : ""}`);
    process.exit(1);
  },
);
