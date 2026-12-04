# Rules for the monthly CPI events (KXCPI)

**Status.** Written on 2026-12-04, before `scripts/measure-cpi.ts` had run and before any stock price was loaded for CPI. The rules don't change after this commit. Results go in section 6, in a later commit.

**What had been seen.** Only Kalshi data: the event list, and the counts in [`docs/scoping/more-series.md`](../scoping/more-series.md) (jumps and out-of-order hours for the 10 events from 26JAN to 26OCT). No stock price and no correlation.

**Stocks:** TLT and QQQ, chosen by economic reasoning in the scoping report.

## 1. Out-of-order hours: drop or repair

The chance that CPI is above a higher strike can't be higher. An hour is **out of order** when a strike's chance is more than 5¢ above the one just below it.

**Compared, on Kalshi data only:**
- **Drop:** the hour has no expected value.
- **Plain repair:** isotonic regression (pool-adjacent-violators) with equal weights. KXCPI strikes are evenly spaced, so this never changes the expected value. It's the same as skipping the check.
- **Weighted repair:** the same, but each strike weighs 1 ÷ the width of its quote, so tight quotes count more.

**Weighted repair is chosen only if all three hold. Otherwise out-of-order hours are dropped.**
1. At least 100 out-of-order hours can be compared with the exact-value markets.
2. Its median gap to them in those hours is at most 0.01 points larger than the median gap in normal hours.
3. Hourly jumps of 0.01 points or more are at most twice as common when either end is a repaired hour as when neither is.

## 2. Coverage

An event is included only if at least **50%** of its trading hours have an expected value, under the choice in section 1.

Trading hours are the tops of the hour from 10 AM to 4 PM New York time on weekdays. They're counted over the 90 days before the event ends, or since it opened if that's later.

## 3. Left out

- **Events with fewer than 5 strikes.** The ladder is too short.
- **KXCPI-25OCT and KXCPI-25NOV.** These are the 2025 shutdown months: BLS never published October's CPI, and November's was the next release.

An event that's left out still shows its Kalshi prices and the reason. It gets no stock comparison or Research, and scans skip it.

## 4. The exact-value check

KXECONSTATCPI asks for the exact CPI number, so its outcomes exclude each other and the Fed decisions' formula fits. Section 6 reports the median gap between the two expected values for each event, over every hour in its last 90 days where both exist.

**The ends of the ladder.** A result at or below the lowest strike counts as the lowest strike. A result above the highest strike counts as 0.1 points above it. So the expected value understates extreme outcomes, and the page's methods text says so.

## 5. Jump sizes

**0.01 points hourly and 0.03 points daily.** Section 6 reports how many jumps of these sizes each event had.

## 6. Results

Not run yet.
