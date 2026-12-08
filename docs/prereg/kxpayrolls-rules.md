# Rules for the monthly jobs events (KXPAYROLLS)

**Status.** Written on 2026-12-07, before any stock price was loaded for payrolls. `scripts/measure-payrolls.ts` had run only its worked example (section 1). The rules don't change after this commit. Results go in section 7, in a later commit, and anything added after them is marked with its date.

**What had been seen.** Only Kalshi data:
- **Every event's market details:** strikes, labels, titles and rules text, and open, close and settlement times.
- **Every event's reported number** (Kalshi's `expiration_value`). 6 of the 45 finished events came in past an end of their ladder:
  - Below the lowest strike: KXPAYROLLS-26FEB, at −92k against −25k.
  - Above the highest: KXPAYROLLS-26MAR (178k against 125k), -26MAY (172k against 150k), -26JAN (130k against 125k), PAYROLLS-24MAR (303k against 300k) and PROLLS-24JAN (353k against 299,999).
- **One event's prices at one hour,** for the worked example in section 1.
- **Kalshi's list of series,** for section 6.
- **The scoping report's counts** (jumps and out-of-order hours for 26JAN to 26OCT, from a prototype) in [`docs/scoping/more-series.md`](../scoping/more-series.md).

No stock price and no correlation.

**The ends weren't fitted to those numbers.** The rule in section 1 was chosen on principle: it uses each ladder's own spacing and adds no new constant. Section 6 measures how much it matters against CPI's rule.

**Stocks:** TLT and KRE, chosen by economic reasoning in the scoping report.

## 1. The expected value

**The number.** BLS reports the month's change in payroll jobs in whole thousands, so values here are in thousands.

**Reading the strikes.** Each market asks whether the number will be above a strike. Kalshi has worded them four ways:

| YES label | Events | Strike |
| --- | --- | --- |
| "Above 200,000" | Most | Above 200 thousand |
| "100,000 or above" | PROLLS-24JAN, PAYROLLS-24FEB | At least 100,000, which Kalshi states as above 99,999: above 99 thousand |
| "100,000" | 2023 | Above 100 thousand |
| "Above 256,000", with no structured strike | KXPAYROLLS-25JAN | Above 256 thousand |

- **Confirmed or not used.** A label counts only if at least one other source states the same strike: the structured strike, the title, or the rules text. No source may contradict it. Otherwise the event has no expected value.
- **Whole thousands.** A strike of s jobs means above ⌊s ÷ 1,000⌋ thousand, because the number is always a whole thousand.

**Between strikes.** Take the open strikes s₁ < … < sₙ, with chances p₁ ≥ … ≥ pₙ that the number is above each.
- The chance the number lands in the gap from sᵢ (exclusive) to sᵢ₊₁ is pᵢ − pᵢ₊₁.
- Across a gap, the chance falls in a straight line, so every whole thousand in the gap is equally likely.
- A gap therefore counts at its middle: sᵢ + (gᵢ + 1) ÷ 2, where gᵢ = sᵢ₊₁ − sᵢ.

**The ends.** The ladder gets one more step at each end, as wide as the gap next to that end:
- **Below.** A number at or below s₁ (chance 1 − p₁) counts as s₁ − (g_low − 1) ÷ 2.
- **Above.** A number above sₙ (chance pₙ) counts as sₙ + (g_high + 1) ÷ 2.
- **Which gap.** g_low is the wider of the two lowest gaps, and g_high the wider of the two highest. Kalshi sometimes adds a strike at last month's number right next to a round one: 303,000 next to 300,000 in PAYROLLS-24APR, and 254,000 next to 250,000 in PAYROLLS-24OCT. That leaves a sliver of a gap at the end, and taking the wider of two keeps one such strike from shrinking the step.
- **Few strikes.** With two strikes open, both ends repeat the one gap. With one open, there's no gap, so that hour has no expected value.

**The formula.** The expected value adds up each range's chance times what it counts as:

> E = (1 − p₁) · (s₁ − (g_low − 1) ÷ 2) + Σᵢ (pᵢ − pᵢ₊₁) · (sᵢ + (gᵢ + 1) ÷ 2) + pₙ · (sₙ + (g_high + 1) ÷ 2)

The code (`ladderValue` in `lib/expected/ladder.ts`) gets the same number another way. It adds a strike g_low below s₁ that the number is certain to be above, and one g_high above sₙ that it's certain not to be, then uses the formula CPI already uses with a tick of 1 thousand.

**CPI is the special case.** CPI's strikes are one tick (0.1 points) apart. Its rule counts a number at or below the lowest strike as the lowest, and one above the highest as one tick above. That is this formula with every gap one tick wide. CPI's code and results don't change.

**What it can't do.** A number far past an end counts as about half a step past it. So E still understates extreme months, and it can't tell a thin tail from a fat one. The page's methods text will say so.

**Worked example: KXPAYROLLS-26SEP at 4:00 PM ET on Oct 1, 2026,** the last trading hour before the Oct 2 release. The strikes are −25, 0, 10, 20, …, 100 and 125 thousand. Both end gaps are 25, so a number past either end counts as 12 below −25 or 13 above 125. Each strike's chance of being above:

| Strike | −25 | 0 | 10 | 20 | 30 | 40 | 50 | 60 | 70 | 80 | 90 | 100 | 125 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Chance above | 0.945 | 0.875 | 0.865 | 0.835 | 0.780 | 0.755 | 0.715 | 0.685 | 0.640 | 0.605 | 0.540 | 0.485 | 0.270 |

| Reported number (thousands) | Chance | Counts as | Chance × counts as |
| --- | --- | --- | --- |
| −25 or less | 0.055 | −37 | −2.04 |
| −24 to 0 | 0.070 | −12 | −0.84 |
| 1 to 10 | 0.010 | 5.5 | 0.06 |
| 11 to 20 | 0.030 | 15.5 | 0.47 |
| 21 to 30 | 0.055 | 25.5 | 1.40 |
| 31 to 40 | 0.025 | 35.5 | 0.89 |
| 41 to 50 | 0.040 | 45.5 | 1.82 |
| 51 to 60 | 0.030 | 55.5 | 1.66 |
| 61 to 70 | 0.045 | 65.5 | 2.95 |
| 71 to 80 | 0.035 | 75.5 | 2.64 |
| 81 to 90 | 0.065 | 85.5 | 5.56 |
| 91 to 100 | 0.055 | 95.5 | 5.25 |
| 101 to 125 | 0.215 | 113 | 24.29 |
| Above 125 | 0.270 | 138 | 37.26 |

- **E = 81.38 thousand**, about 81,400 jobs. Under CPI's rule it would be 78.80 thousand: 126 at the top and −25 at the bottom.
- **BLS reported 29,000** the next morning.
- **Reproducible.** `scripts/measure-payrolls.ts --example` prints these tables, and `lib/expected/payrolls.test.ts` checks that the ranges add up to the code's value.

## 2. Out-of-order hours: drop or repair

The chance of being above a higher strike can't be higher. As for CPI, an hour is **out of order** when a strike's chance is more than 5¢ above the one just below it.

**Three candidates, on Kalshi data only:**
- **Drop:** the hour has no expected value.
- **Plain repair:** isotonic regression (pool-adjacent-violators) with equal weights. For CPI this never changed the value. **Here it can.** A strike's chance weighs (gap below it + gap above it) ÷ 2 in E, so pooling two chances moves value between strikes with different weights. For example, take strikes 0, 10, 20 and 120 thousand with chances 0.8, 0.5, 0.6 and 0.1. Pooling the middle two to 0.55 lowers E by 2.25 thousand.
- **Weighted repair:** the same, but each strike weighs 1 ÷ the width of its quote, so tight quotes count more.

**A repair is chosen only if all three bars hold.**
1. At least 100 hourly changes touch a repaired hour.
2. Hourly jumps (at least section 5's hourly size) are at most twice as common in hourly changes that touch a repaired hour as in those that don't.
3. Daily jumps (at least section 5's daily size) are at most twice as common in daily changes with a repaired hour at either end as in those without. There must be at least 30 such daily changes, or this bar fails.

**How changes are counted.**
- A change counts only between two hours with the same strikes open.
- Hourly changes stay within one session (10 AM to 4 PM New York time).
- Daily changes run from one weekday's 4 PM to the next.
- The bars cover every finished event that section 3's listed rules keep, before the coverage rule, as for CPI.

**Why CPI's second bar is gone.** CPI compared repaired hours with KXECONSTATCPI, its exact-value markets. Jobs have none (section 6). The third bar takes its place: jobs pages will open on daily results, so a repair must not make daily jumps either.

**The choice:**
- If neither repair qualifies, out-of-order hours are dropped.
- If one qualifies, it's used.
- If both qualify, the one with the lower ratio in bar 2 is used. A tie goes to plain.

## 3. Which events are studied

- **At least 5 strikes.** Every event listed by 2026-12-07 has at least 6, so this rule leaves none out yet.
- **Readable strikes** (section 1).
- **Not a 2025 shutdown month.** KXPAYROLLS-25SEP, -25OCT and -25NOV are left out:
  - Kalshi stopped September's and October's markets on their usual release mornings, Oct 3 and Nov 7, 2025. No report came out either day.
  - BLS published September's number on Nov 20, and October's together with November's on Dec 16, 2025.
  - November's market traded through the shutdown's gap in data and settled on that combined report.
- **Coverage.** At least **50%** of the event's trading hours must have an expected value, under the choice in section 2.
  - Trading hours are the tops of the hour from 10 AM to 4 PM New York time on weekdays, over the 90 days before the event ends, or since it opened if that's later.
  - An event that's still open is measured up to now, so it can move in or out of the study while it trades. That's the rule CPI added on 2026-12-04, written in here from the start.
- **KXPAYROLLS-26JAN stays in.** BLS moved its release from Feb 6 to Feb 11, 2026 because of a partial shutdown. Kalshi kept it trading until that morning, and section 4's guard ends its expected value at the release.

An event that's left out still shows its Kalshi prices and the reason. It gets no stock comparison or Research, and scans skip it.

## 4. Release time

Jobs reports come out at 8:30 AM New York time. The expected value has to stop at the release, not at Kalshi's close.

**Kalshi's closes, from its market data.** Every market in an event closes at the same time.

| Events | Kalshi closed | The report |
| --- | --- | --- |
| 43 events | 8:25 AM (to mid-2025) or 8:29 AM on the release morning | 8:30 AM that morning |
| KXPAYROLLS-26JAN | **10:00 AM**, Feb 11, 2026 | 8:30 AM, Feb 11, moved from Feb 6 by the partial shutdown |
| KXPAYROLLS-25SEP | 8:29 AM, Oct 3, 2025, the original date | Nov 20, 2025 |
| KXPAYROLLS-25OCT | 8:29 AM, Nov 7, 2025, the original date | Dec 16, 2025, together with November's |

The 43 include KXPAYROLLS-25NOV, which closed on Dec 16, 2025, the day of the combined report, and KXPAYROLLS-26DEC, which is still open and set to close at 8:29 AM on Jan 8, 2027.

**The guard.** `closeBeforeRelease` (`lib/expected/releases.ts`) ends each event at its close or at 8:30 AM on the release morning, whichever is earlier.
- **Events without a listed date.** A close between 8:30 AM and noon counts as 8:30 that morning. KXPAYROLLS-26JAN's 10:00 AM close becomes 8:30 AM, and `lib/expected/payrolls.test.ts` checks that.
- **Every other close** is before 8:30 on its morning and stays where it is. Section 7 checks every event again from Kalshi's data.
- **25SEP and 25OCT** closed before any report, so nothing leaked, but section 3 leaves them out.
- **Before release.** BLS's dates for 2027 go into `releases.ts`, so future events don't depend on the morning rule. BLS's own pages disagree on the August 2027 date, so it's checked before it's added.

## 5. Jump sizes

They're chosen by this rule, from Kalshi data only, before any stock data is loaded. Section 7 gives the result, which then goes into the code.

- **The data.** The drop series, whose hours every method agrees on, over the events with at least 50% coverage under drop.
- **Hourly.** The smallest of 0.5, 1, 2, 3 or 5 thousand at which jumps are at most **5%** of hourly changes across those events. CPI's default gave 4.5% (457 of 10,200). If none qualifies, 5.
- **Daily.** The smallest of 2, 3, 5, 10 or 20 thousand at which at least **3 in 4** events keep at least **10 quiet days** in their last 90 days. If none qualifies, 20.
  - A quiet day is a weekday 4 PM with no daily jump within 5 trading days of it, the daily event window. The first day doesn't count, since it has no change.
  - 10 is the fewest the market-adjusted event study needs to estimate beta (`MIN_PAIRS`). CPI's fixed daily size sometimes left too few, and this rule guards against that.
  - These days include holidays. The app uses the stock's real trading days, so its counts can differ slightly.
- **The order.** The sizes are chosen first, then section 2's choice, then section 3's list of events.

## 6. Cross-checks

**No exact-value market exists for jobs.** All 17,538 of Kalshi's series were checked on 2026-12-07. The closest:
- **KXUSNFP:** another ladder ("Above 90K"), with 3 events (the March to May 2026 numbers) of 25k to 80k contracts each.
- **KXPROLLS:** exclusive ranges ("400,000 to 499,999"), but only from 2022 to February 2023, before this ladder began, so no month overlaps.
- **KXEMPLOYMENTCOMBO:** the unemployment rate and payroll ranges together, with a few coarse job ranges.

So the exact-value check that CPI had can't be done.

**Reported, but not used for any choice:**
1. **The last hour against the reported number.** For each finished event studied: the error's mean, median and mean absolute size.
2. **KXUSNFP.** Its expected value by the same rules, for the 3 months both series list, matched by release date. The table gives the level gap, and whether hourly and daily changes go the same way, in the same form as CPI's. KXUSNFP-26MAY08 closed at 9:21 AM, so the guard cuts it at 8:30.
3. **How much the ends matter.** The repeated gap against CPI's rule, under section 2's choice:
   - For each event, the median and largest difference between the two values.
   - How many events' median difference reaches the hourly or daily jump size.
   - Jump counts and last-hour errors under both rules.

## 7. Results

Not yet measured.
