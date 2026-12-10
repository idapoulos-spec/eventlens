import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAppSql } from "@/lib/store/db";
import type { Sql } from "@/lib/store/sql";
import { createTestDb } from "@/lib/store/test-db";
import { kalshiDataUpdated, resetKalshiDataUpdated, UPDATED_FRESH_MS, UPDATED_RETRY_MS } from "./updated";
import { HOUR_MS, STALE_AFTER_MS } from "./window";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/store/db", () => ({ getAppSql: vi.fn(() => null) }));
const appSql = vi.mocked(getAppSql);

const NOW = Date.UTC(2026, 11, 10, 14, 47);

/** A store whose run query answers with `finished` as the last successful run, or throws. */
function stubStore(answer: () => Date | null | Error) {
  const query = vi.fn(async () => {
    const value = answer();
    if (value instanceof Error) throw value;
    return value === null ? [] : [{ which: "ok", id: 7, status: "ok", started_at: new Date(value.getTime() - 60_000), finished_at: value, error: null }];
  });
  appSql.mockReturnValue({ query } as unknown as Sql);
  return query;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  resetKalshiDataUpdated();
});
afterEach(() => {
  vi.useRealTimers();
  appSql.mockReset();
  appSql.mockReturnValue(null);
  vi.restoreAllMocks();
});

describe("kalshiDataUpdated", () => {
  it("is null, and reads nothing, without a store", async () => {
    expect(await kalshiDataUpdated()).toBeNull();
  });

  it("reads when the last successful Kalshi run finished, from a real store", async () => {
    const db = await createTestDb();
    try {
      await db.sql.query(
        `insert into collection_runs (collector, mode, trigger, started_at, finished_at, status) values
           ('kalshi', 'incremental', 'schedule', $1, $2, 'ok'),
           ('kalshi', 'incremental', 'schedule', $3, $4, 'failed'),
           ('stocks', 'incremental', 'schedule', $3, $4, 'ok')`,
        [new Date(NOW - 5 * HOUR_MS), new Date(NOW - 5 * HOUR_MS + 60_000), new Date(NOW - HOUR_MS), new Date(NOW - HOUR_MS + 60_000)],
      );
      appSql.mockReturnValue(db.sql);
      expect(await kalshiDataUpdated()).toEqual({ at: NOW - 5 * HOUR_MS + 60_000, stale: false });
    } finally {
      await db.close();
    }
  });

  it("says when it's older than the health check allows, and is null before any successful run", async () => {
    let finished: Date | null = new Date(NOW - STALE_AFTER_MS);
    stubStore(() => finished);
    expect(await kalshiDataUpdated()).toEqual({ at: NOW - STALE_AFTER_MS, stale: false });
    vi.setSystemTime(NOW + 60_000);
    expect(await kalshiDataUpdated()).toEqual({ at: NOW - STALE_AFTER_MS, stale: true });

    resetKalshiDataUpdated();
    finished = null;
    expect(await kalshiDataUpdated()).toBeNull();
  });

  it("reads once per few minutes, and once for calls that come together", async () => {
    const query = stubStore(() => new Date(NOW - HOUR_MS));
    await Promise.all([kalshiDataUpdated(), kalshiDataUpdated(), kalshiDataUpdated()]);
    expect(query).toHaveBeenCalledTimes(1);

    vi.setSystemTime(NOW + UPDATED_FRESH_MS - 1);
    await kalshiDataUpdated();
    expect(query).toHaveBeenCalledTimes(1);
    vi.setSystemTime(NOW + UPDATED_FRESH_MS);
    await kalshiDataUpdated();
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("keeps the last value through a failed read, logs one fixed line, and tries again after a minute", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let answer: Date | Error = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    const query = stubStore(() => answer);
    expect(await kalshiDataUpdated()).toBeNull();
    expect(warn.mock.calls).toEqual([["[store] Kalshi data last updated unavailable (timeout); using live data"]]);

    vi.setSystemTime(NOW + UPDATED_RETRY_MS - 1);
    expect(await kalshiDataUpdated()).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);

    answer = new Date(NOW - HOUR_MS);
    vi.setSystemTime(NOW + UPDATED_RETRY_MS);
    expect(await kalshiDataUpdated()).toEqual({ at: NOW - HOUR_MS, stale: false });

    answer = Object.assign(new Error("denied"), { code: "42501" });
    vi.setSystemTime(NOW + UPDATED_RETRY_MS + UPDATED_FRESH_MS);
    expect(await kalshiDataUpdated()).toEqual({ at: NOW - HOUR_MS, stale: false });
    expect(query).toHaveBeenCalledTimes(3);
  });
});
