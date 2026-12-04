# Rules for the monthly CPI events (KXCPI)

**Status.** Written on 2026-12-04, before `scripts/measure-cpi.ts` had run and before any stock price was loaded for CPI. The rules don't change after this commit. Results go in section 6, in a later commit. One rule was added after the results and is marked with its date, in section 2.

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

**Added on 2026-12-04, after the results in section 6:** an event that's still open is measured up to now, since it hasn't ended. So it can move in or out of the study while it trades. The measured results cover finished events only, so this didn't affect them.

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

Measured on 2026-12-04 with `scripts/measure-cpi.ts`, from Kalshi data only. No stock price had been loaded for CPI.

**Choice: out-of-order hours are dropped.** Weighted repair failed two of its three conditions:

| Condition | Needed | Measured | |
| --- | --- | --- | --- |
| Out-of-order hours to compare | at least 100 | 1,299 | met |
| Median gap: those hours minus normal hours | at most 0.01 points | 0.0102 (0.0430 − 0.0328) | missed, barely |
| Hourly jumps of 0.01 or more, against normal hours | at most 2× as common | 4.11× (252 of 1,398 against 505 of 11,515) | missed |

The second condition alone was nearly a tie. The third wasn't close: 18% of hourly changes touching a repaired hour were jumps, against 4% elsewhere. The likeliest reason is noisy quotes, but that wasn't tested.

**Coverage.** Dropping keeps 71% of all trading hours, and either repair would keep 80%. Under the 50% rule, dropping includes 42 of the 54 finished events that have enough strikes and aren't shutdown months. Either repair would have included 47. The 12 left out are CPI-23FEB, CPI-23MAY, CPI-23JUN, CPI-23JUL, CPI-23AUG, CPI-23SEP, CPI-23OCT, CPI-23NOV, CPI-24JAN, CPI-24FEB, CPI-24OCT and KXCPI-26JUL.

**The exact-value markets.** In normal hours, the ladder's expected value is a median 0.033 points from KXECONSTATCPI's, over 11 events. That's more than the 0.01 hourly jump. KXECONSTATCPI's own chances add up to a median 1.04 rather than 1, so it isn't an exact reference either.

**The last hour, against the reported number.** The ladder averaged 0.006 points too high over 52 events, and KXECONSTATCPI 0.026 too low over 7. A number past either end of the ladder counts as that end. This check was added after the first run.

**Changes against the level (added on 2026-12-04, after the results).** This asks whether the ladder's *changes* agree with KXECONSTATCPI better than its *level* does. The table compares both expected values over the same trading hours and days, with the median gaps in points:

| Spans | n | Level gap | Change gap | Same direction | Opposite | No change |
| --- | --- | --- | --- | --- | --- | --- |
| Hourly, all | 1947 | 0.0333 | 0.0019 | 434 | 439 | 1074 |
| Hourly, jumps of 0.01 or more | 153 | 0.0379 | 0.0145 | 58 | 28 | 67 |
| Daily, all | 285 | 0.0320 | 0.0120 | 142 | 107 | 36 |
| Daily, jumps of 0.03 or more | 54 | 0.0640 | 0.0495 | 33 | 16 | 5 |

- **In size, yes.** The gap in changes is smaller than the gap in levels in every row.
- **In direction, only partly.** On jumps, the two moved the same way about twice as often as opposite ways. Across all hourly changes, they split evenly.

The page says both. An event study rests on jumps, so read CPI's with that in mind.

**Jumps.** The included events had 457 hourly jumps of 0.01 points or more in 10,200 hourly changes, and 209 daily jumps of 0.03 or more in 1,602 daily ones.

### Each event

Shares are rounded down, so one just short of 50% never shows as 50%. The 9 events before CPI-22MAR have fewer than 5 strikes, and KXCPI-25OCT and KXCPI-25NOV are shutdown months. They're left out before this step.

| Event | Strikes | Trading hours | Drop | Plain repair | Weighted repair | Hourly jumps | Daily jumps | Included |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CPI-22MAR | 7 | 161 | 100% | 100% | 100% | 8 of 138 | 0 of 22 | yes |
| CPI-22APR | 12 | 252 | 90% | 92% | 92% | 12 of 193 | 6 of 28 | yes |
| CPI-22MAY | 12 | 406 | 82% | 84% | 84% | 20 of 286 | 8 of 43 | yes |
| CPI-22JUN | 13 | 448 | 96% | 100% | 100% | 27 of 368 | 14 of 59 | yes |
| CPI-22JUL | 11 | 448 | 96% | 96% | 96% | 18 of 370 | 11 of 58 | yes |
| CPI-22AUG | 15 | 448 | 99% | 100% | 100% | 22 of 379 | 13 of 60 | yes |
| CPI-22SEP | 11 | 448 | 98% | 100% | 100% | 15 of 377 | 6 of 62 | yes |
| CPI-22OCT | 8 | 448 | 99% | 100% | 100% | 11 of 382 | 7 of 63 | yes |
| CPI-22NOV | 10 | 448 | 99% | 100% | 100% | 12 of 379 | 5 of 62 | yes |
| CPI-22DEC | 12 | 356 | 89% | 90% | 90% | 8 of 272 | 5 of 43 | yes |
| CPI-23JAN | 9 | 448 | 88% | 90% | 90% | 5 of 338 | 6 of 54 | yes |
| CPI-23FEB | 9 | 448 | 40% | 46% | 46% | 2 of 153 | 1 of 25 | no |
| CPI-23MAR | 9 | 448 | 50% | 54% | 54% | 4 of 193 | 2 of 32 | yes |
| CPI-23APR | 9 | 448 | 69% | 69% | 69% | 13 of 266 | 7 of 43 | yes |
| CPI-23MAY | 11 | 448 | 49% | 49% | 49% | 1 of 190 | 1 of 29 | no |
| CPI-23JUN | 9 | 448 | 6% | 15% | 15% | 1 of 24 | 0 of 3 | no |
| CPI-23JUL | 13 | 448 | 43% | 50% | 50% | 2 of 165 | 0 of 24 | no |
| CPI-23AUG | 9 | 448 | 39% | 43% | 43% | 5 of 150 | 0 of 23 | no |
| CPI-23SEP | 12 | 448 | 20% | 48% | 48% | 2 of 79 | 0 of 9 | no |
| CPI-23OCT | 12 | 448 | 7% | 25% | 25% | 4 of 28 | 1 of 4 | no |
| CPI-23NOV | 11 | 448 | 28% | 43% | 43% | 2 of 105 | 0 of 18 | no |
| CPI-23DEC | 7 | 217 | 74% | 77% | 77% | 2 of 138 | 1 of 22 | yes |
| CPI-24JAN | 6 | 209 | 22% | 58% | 58% | 4 of 38 | 0 of 3 | no |
| CPI-24FEB | 8 | 300 | 44% | 74% | 74% | 6 of 112 | 1 of 14 | no |
| CPI-24MAR | 7 | 287 | 73% | 77% | 77% | 11 of 178 | 6 of 29 | yes |
| CPI-24APR | 8 | 315 | 87% | 98% | 98% | 4 of 235 | 4 of 38 | yes |
| CPI-24MAY | 8 | 308 | 58% | 60% | 60% | 5 of 154 | 2 of 24 | yes |
| CPI-24JUN | 8 | 280 | 81% | 84% | 84% | 8 of 194 | 2 of 27 | yes |
| CPI-24JUL | 8 | 308 | 66% | 82% | 82% | 2 of 175 | 0 of 27 | yes |
| CPI-24AUG | 8 | 301 | 66% | 78% | 78% | 3 of 172 | 1 of 25 | yes |
| CPI-24SEP | 8 | 280 | 59% | 72% | 72% | 5 of 143 | 0 of 22 | yes |
| CPI-24OCT | 8 | 308 | 40% | 66% | 66% | 3 of 102 | 2 of 13 | no |
| KXCPI-24NOV | 8 | 238 | 98% | 98% | 98% | 3 of 200 | 2 of 31 | yes |
| KXCPI-24DEC | 7 | 175 | 82% | 100% | 100% | 2 of 122 | 1 of 15 | yes |
| KXCPI-25JAN | 7 | 308 | 84% | 84% | 84% | 3 of 221 | 4 of 34 | yes |
| KXCPI-25FEB | 7 | 273 | 82% | 82% | 82% | 5 of 191 | 0 of 29 | yes |
| KXCPI-25MAR | 5 | 280 | 95% | 100% | 100% | 3 of 227 | 2 of 36 | yes |
| KXCPI-25APR | 7 | 301 | 91% | 91% | 91% | 15 of 233 | 6 of 36 | yes |
| KXCPI-25MAY | 7 | 301 | 74% | 80% | 80% | 4 of 189 | 1 of 28 | yes |
| KXCPI-25JUN | 8 | 308 | 96% | 99% | 99% | 4 of 252 | 2 of 43 | yes |
| KXCPI-25JUL | 6 | 301 | 66% | 67% | 67% | 5 of 170 | 5 of 27 | yes |
| KXCPI-25AUG | 6 | 287 | 97% | 98% | 98% | 3 of 239 | 0 of 36 | yes |
| KXCPI-25SEP | 6 | 315 | 100% | 100% | 100% | 8 of 269 | 3 of 43 | yes |
| KXCPI-25DEC | 6 | 119 | 100% | 100% | 100% | 6 of 102 | 3 of 16 | yes |
| KXCPI-26JAN | 6 | 155 | 100% | 100% | 100% | 3 of 132 | 1 of 22 | yes |
| KXCPI-26FEB | 6 | 281 | 74% | 81% | 81% | 2 of 176 | 2 of 26 | yes |
| KXCPI-26MAR | 15 | 259 | 96% | 100% | 100% | 19 of 208 | 10 of 34 | yes |
| KXCPI-26APR | 12 | 399 | 89% | 98% | 98% | 28 of 303 | 7 of 44 | yes |
| KXCPI-26MAY | 14 | 448 | 97% | 99% | 99% | 37 of 372 | 21 of 59 | yes |
| KXCPI-26JUN | 9 | 448 | 96% | 100% | 100% | 37 of 367 | 11 of 60 | yes |
| KXCPI-26JUL | 10 | 448 | 45% | 100% | 100% | 16 of 169 | 3 of 24 | no |
| KXCPI-26AUG | 15 | 448 | 75% | 100% | 100% | 12 of 275 | 8 of 41 | yes |
| KXCPI-26SEP | 14 | 448 | 72% | 98% | 98% | 19 of 262 | 8 of 40 | yes |
| KXCPI-26OCT | 12 | 448 | 94% | 99% | 99% | 24 of 360 | 6 of 59 | yes |

### Gap to the exact-value markets (median, points)

| Event | Normal hours | Gap | Out-of-order hours | Gap, plain repair | Gap, weighted repair |
| --- | --- | --- | --- | --- | --- |
| KXCPI-25DEC | 572 | 0.016 | 0 | — | — |
| KXCPI-26JAN | 13 | 0.001 | 0 | — | — |
| KXCPI-26FEB | 616 | 0.021 | 0 | — | — |
| KXCPI-26MAR | 921 | 0.067 | 15 | 0.029 | 0.060 |
| KXCPI-26APR | 1612 | 0.033 | 123 | 0.234 | 0.273 |
| KXCPI-26MAY | 1738 | 0.053 | 46 | 0.026 | 0.032 |
| KXCPI-26JUN | 1634 | 0.032 | 28 | 0.039 | 0.033 |
| KXCPI-26JUL | 692 | 0.018 | 244 | 0.031 | 0.019 |
| KXCPI-26AUG | 273 | 0.009 | 359 | 0.049 | 0.047 |
| KXCPI-26SEP | 1223 | 0.034 | 399 | 0.067 | 0.066 |
| KXCPI-26OCT | 1854 | 0.033 | 85 | 0.006 | 0.008 |
| **All** | 11148 | 0.0328 | 1299 | 0.0424 | 0.0430 |

### Notes on how this was run

- **Two runs.** The first run gave the same choice. Afterwards the script changed in two ways: shares are rounded down, and it also checks the last hour against the reported number. Neither touches the rules.
- **Events still open.** The rule for them was added after these results: see section 2.
