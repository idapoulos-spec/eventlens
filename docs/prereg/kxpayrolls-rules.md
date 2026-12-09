# Rules for the monthly jobs events (KXPAYROLLS)

**Status.** Sections 1 to 6 were written on 2026-12-07 (ab00a93), before any stock price was loaded for payrolls. `scripts/measure-payrolls.ts` had run only its worked example (section 1). Section 7 has the results, measured the same day. One rule was added after them, on 2026-12-07, from Kalshi data only and before any stock data was loaded: hours with no quote at all have no expected value (section 3). It's marked with its date wherever it appears. Nothing else has changed.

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
- **Hours with no quote at all.** *Added on 2026-12-07, after the first results, from Kalshi data only, before any stock data was loaded.* An hour when no open strike has a usable quote has no expected value. In such an hour, every chance comes from the quote rules for silent strikes (0 if last at 5¢ or less or never quoted, 1 if last at 95¢ or more), so E says nothing about the market. Section 7 shows how this was found and what it changes. CPI's rules don't include it.
- **Coverage.** At least **50%** of the event's trading hours must have an expected value, under the choice in section 2 and the rule above.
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

Measured on 2026-12-07 with `scripts/measure-payrolls.ts`, from Kalshi data only (570 requests). No stock price had been loaded for payrolls.

**The choices:**
- **Out-of-order hours are dropped.** Both repairs missed bars 2 and 3.
- **Jumps are 2 thousand jobs hourly and 20 thousand daily.**
- **37 of the 42 finished events are studied,** under the rule for hours with no quote at all (section 3, added on 2026-12-07 after these results). PROLLS-23OCT and PROLLS-23NOV have too little coverage as the rules were first written. The added rule also takes PROLLS-23JUN, -23JUL and -23AUG below 50% (46%, 29% and 43%). The 3 shutdown months were left out before any history was read.
- **The added rule changes neither choice above.** See "Found after the results" below.

The tables that follow are the results as the rules were first written, with 40 events studied, kept as the record. The last subsection gives the same measurements with the added rule.

### Drop or repair

Jumps are compared at section 5's sizes. Outside out-of-order hours, there were 419 hourly jumps in 8,972 hourly changes and 39 daily jumps in 1,391 daily ones.

| Repair | Hourly changes touching a repaired hour (bar 1: at least 100) | Hourly jumps there | Ratio (bar 2: at most 2×) | Daily changes with a repaired end (at least 30) | Daily jumps there | Ratio (bar 3: at most 2×) | Qualifies |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Plain | 442, met | 94 | 4.55×, missed | 90 | 29 | 11.49×, missed | no |
| Weighted | 442, met | 81 | 3.92×, missed | 90 | 22 | 8.72×, missed | no |

Neither repair was close: about 1 in 5 hourly changes next to a repaired hour was a jump, against 1 in 21 elsewhere. As for CPI, the likeliest reason is noisy quotes, but that wasn't tested.

### Jump sizes

These use the drop series of the 40 events with at least 50% coverage under drop.

| Hourly size (thousands) | 0.5 | 1 | **2** | 3 | 5 |
| --- | --- | --- | --- | --- | --- |
| Jumps, of 8,798 hourly changes | 1,492 | 861 | 412 | 250 | 129 |
| Share (at most 5%) | 17.0% | 9.8% | **4.7%** | 2.8% | 1.5% |
| Median per event | 32.5 | 17 | 7 | 4 | 2 |

| Daily size (thousands) | 2 | 3 | 5 | 10 | **20** |
| --- | --- | --- | --- | --- | --- |
| Events with at least 10 quiet days (at least 3 in 4) | 12 of 40 | 14 of 40 | 20 of 40 | 26 of 40 | **36 of 40** |
| Median quiet days | 4 | 4.5 | 9.5 | 18 | 22 |
| Median daily jumps per event | 12.5 | 8 | 5 | 3 | 1 |

**Daily jumps are rare at 20 thousand.** The 40 events have 39 daily jumps in 1,365 daily changes. 14 events have none, and the median is 1.
- **Why the size is so large.** 25 of the 30 events before KXPAYROLLS-25DEC opened only 4 to 7 weeks before their release, so they have just 20 to 35 trading days. One jump's 5-day window on either side takes 11 of them.
- **The scoping report's sizes would have failed.** Its 1 and 5 thousand came from a prototype. At 1 thousand, 9.8% of hourly changes are jumps, and at 5 thousand only half the events keep 10 quiet days.

### Release time

**The script's table matches section 4.**
- Each of the 46 events closed at a single time.
- The guard moved one end: KXPAYROLLS-26JAN's, from Kalshi's 10:00 AM close to 8:30 AM on Feb 11, 2026.
- Every other event closed at 8:25 or 8:29 AM and settled that same day. The exceptions are KXPAYROLLS-25SEP and -25OCT, which settled on Nov 20 and Dec 16, 2025, and KXPAYROLLS-26DEC, which hasn't settled yet.

### Each event

- **Coverage** is the share of trading hours with an expected value under each method. Shares are rounded down, so one just short of 50% never shows as 50%.
- **Jumps** are under drop, at the sizes above.
- **Quiet days** are weekdays at 4 PM with no daily jump within 5 days.
- **Reported** is BLS's number in thousands, as Kalshi settled it.
- **No hour had only one strike open,** so the rule for that case never applied.

| Event | Strikes | Trading hours | Out of order | Drop | Plain repair | Weighted repair | Hourly jumps (≥ 2) | Daily jumps (≥ 20) | Quiet days | Reported | Included |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PROLLS-23MAR | 6 | 140 | 3 | 97% | 100% | 100% | 20 of 116 | 1 of 19 | 13 | 236 | yes |
| PROLLS-23APR | 6 | 140 | 0 | 100% | 100% | 100% | 19 of 120 | 1 of 19 | 8 | 253 | yes |
| PROLLS-23MAY | 6 | 140 | 2 | 98% | 100% | 100% | 10 of 117 | 1 of 19 | 10 | 339 | yes |
| PROLLS-23JUN | 6 | 154 | 73 | 50% | 98% | 98% | 5 of 66 | 3 of 9 | 7 | 209 | yes |
| PROLLS-23JUL | 6 | 294 | 0 | 84% | 84% | 84% | 9 of 211 | 3 of 33 | 20 | 187 | yes |
| PROLLS-23AUG | 6 | 434 | 30 | 78% | 85% | 85% | 7 of 293 | 0 of 47 | 61 | 187 | yes |
| PROLLS-23SEP | 6 | 448 | 14 | 80% | 83% | 83% | 16 of 309 | 1 of 48 | 52 | 336 | yes |
| PROLLS-23OCT | 6 | 448 | 102 | 7% | 30% | 30% | 1 of 30 | 0 of 4 | 63 | 150 | no |
| PROLLS-23NOV | 7 | 448 | 7 | 37% | 39% | 39% | 6 of 144 | 0 of 22 | 63 | 199 | no |
| PROLLS-23DECB | 6 | 139 | 2 | 98% | 100% | 100% | 3 of 116 | 0 of 19 | 19 | 216 | yes |
| PROLLS-24JAN | 7 | 161 | 2 | 98% | 100% | 100% | 7 of 135 | 0 of 20 | 22 | 353 | yes |
| PAYROLLS-24FEB | 8 | 175 | 0 | 100% | 100% | 100% | 18 of 150 | 1 of 23 | 15 | 275 | yes |
| PAYROLLS-24MAR | 10 | 210 | 13 | 92% | 98% | 98% | 14 of 164 | 3 of 25 | 17 | 303 | yes |
| PAYROLLS-24APR | 10 | 210 | 14 | 81% | 88% | 88% | 12 of 143 | 1 of 21 | 23 | 175 | yes |
| PAYROLLS-24MAY | 8 | 245 | 27 | 66% | 77% | 77% | 4 of 137 | 0 of 20 | 34 | 272 | yes |
| PAYROLLS-24JUN | 8 | 210 | 7 | 91% | 95% | 95% | 7 of 165 | 1 of 25 | 18 | 206 | yes |
| PAYROLLS-24JUL | 8 | 210 | 14 | 93% | 100% | 100% | 12 of 168 | 1 of 25 | 20 | 114 | yes |
| PAYROLLS-24AUG | 7 | 245 | 0 | 96% | 96% | 96% | 13 of 203 | 2 of 32 | 21 | 142 | yes |
| PAYROLLS-24SEP | 8 | 210 | 0 | 100% | 100% | 100% | 6 of 180 | 0 of 28 | 29 | 254 | yes |
| PAYROLLS-24OCT | 8 | 210 | 15 | 88% | 95% | 95% | 11 of 156 | 1 of 22 | 22 | 12 | yes |
| KXPAYROLLS-24NOV | 9 | 217 | 13 | 91% | 97% | 97% | 20 of 166 | 1 of 23 | 19 | 227 | yes |
| KXPAYROLLS-24DEC | 8 | 245 | 3 | 87% | 88% | 88% | 4 of 182 | 3 of 29 | 7 | 256 | yes |
| KXPAYROLLS-25JAN | 8 | 210 | 2 | 99% | 100% | 100% | 24 of 177 | 1 of 28 | 22 | 143 | yes |
| KXPAYROLLS-25FEB | 7 | 210 | 64 | 69% | 100% | 100% | 10 of 125 | 1 of 19 | 22 | 151 | yes |
| KXPAYROLLS-25MAR | 7 | 210 | 0 | 100% | 100% | 100% | 23 of 180 | 2 of 29 | 14 | 228 | yes |
| KXPAYROLLS-25APR | 7 | 210 | 0 | 100% | 100% | 100% | 28 of 180 | 4 of 29 | 7 | 177 | yes |
| KXPAYROLLS-25MAY | 7 | 245 | 0 | 100% | 100% | 100% | 25 of 210 | 1 of 34 | 23 | 139 | yes |
| KXPAYROLLS-25JUN | 7 | 203 | 1 | 90% | 91% | 91% | 9 of 156 | 1 of 25 | 17 | 147 | yes |
| KXPAYROLLS-25JUL | 8 | 210 | 0 | 100% | 100% | 100% | 15 of 179 | 1 of 28 | 19 | 73 | yes |
| KXPAYROLLS-25AUG | 10 | 245 | 0 | 100% | 100% | 100% | 6 of 209 | 1 of 33 | 23 | 22 | yes |
| KXPAYROLLS-25DEC | 13 | 448 | 1 | 99% | 100% | 100% | 4 of 383 | 0 of 61 | 63 | 50 | yes |
| KXPAYROLLS-26JAN | 13 | 448 | 2 | 98% | 98% | 98% | 3 of 376 | 0 of 63 | 63 | 130 | yes |
| KXPAYROLLS-26FEB | 13 | 448 | 7 | 93% | 95% | 95% | 6 of 360 | 0 of 58 | 63 | −92 | yes |
| KXPAYROLLS-26MAR | 16 | 448 | 3 | 79% | 79% | 79% | 6 of 303 | 0 of 47 | 63 | 178 | yes |
| KXPAYROLLS-26APR | 19 | 448 | 2 | 91% | 92% | 92% | 7 of 347 | 1 of 55 | 52 | 115 | yes |
| KXPAYROLLS-26MAY | 17 | 448 | 1 | 93% | 93% | 93% | 3 of 357 | 0 of 53 | 63 | 172 | yes |
| KXPAYROLLS-26JUN | 15 | 448 | 10 | 83% | 85% | 85% | 4 of 316 | 1 of 48 | 52 | 57 | yes |
| KXPAYROLLS-26JUL | 13 | 448 | 1 | 90% | 90% | 90% | 7 of 347 | 0 of 52 | 63 | −23 | yes |
| KXPAYROLLS-26AUG | 19 | 448 | 0 | 64% | 64% | 64% | 3 of 249 | 0 of 37 | 63 | 162 | yes |
| KXPAYROLLS-26SEP | 13 | 448 | 17 | 87% | 91% | 91% | 4 of 331 | 1 of 46 | 52 | 29 | yes |
| KXPAYROLLS-26OCT | 13 | 448 | 23 | 94% | 99% | 99% | 1 of 360 | 0 of 57 | 63 | 165 | yes |
| KXPAYROLLS-26NOV | 19 | 448 | 10 | 93% | 95% | 95% | 7 of 356 | 0 of 57 | 63 | −6 | yes |

Dropping keeps 84% of all trading hours, and either repair would keep 88%. Every method includes the same 40 events.

### The ends: repeating the end gap against CPI's rule

Your sensitivity check, under drop, over the 40 events studied:
- **Every event's value changes at some hour,** because any chance past an end moves it.
- **By the jump sizes:** 7 of the 40 events have a median difference of at least 2 thousand (the hourly jump size), and 1 has at least 20 thousand (the daily size). That 1 is PROLLS-23JUL, and the hours behind it had no quote at all (below).
- **On the 12 events from KXPAYROLLS-25DEC on,** with 13 to 19 strikes and 25-thousand end gaps, the median difference is 0.6 to 2.5 thousand, and the largest is 12.
- **The largest differences of 49.5 thousand** in older events are hours when no strike was quoted, so every chance came from the silent-strike rules.

| | Hourly jumps (≥ 2) | Daily jumps (≥ 20) | Last hour minus reported: mean | Median | Mean absolute size |
| --- | --- | --- | --- | --- | --- |
| Repeated end gap (the rule) | 412 of 8,798 | 39 of 1,365 | −10.5 | −18.8 | 71.4 |
| CPI's rule | 387 of 8,798 | 35 of 1,365 | −11.3 | −18.3 | 70.8 |

The last-hour figures cover the 34 of the 40 events that have a value in their last hour before the release. The ends hardly change how close that hour came to the reported number. The miss is mostly the surprise itself: KXPAYROLLS-26FEB came in at −92 thousand.

| Event | Hours compared | Median difference | Largest |
| --- | --- | --- | --- |
| PROLLS-23MAR | 137 | 2.23 | 49.50 |
| PROLLS-23APR | 140 | 0.49 | 49.50 |
| PROLLS-23MAY | 138 | 0.99 | 49.50 |
| PROLLS-23JUN | 78 | 1.98 | 49.50 |
| PROLLS-23JUL | 247 | 49.50 | 49.50 |
| PROLLS-23AUG | 342 | 1.24 | 49.50 |
| PROLLS-23SEP | 362 | 2.72 | 49.50 |
| PROLLS-23DECB | 137 | 0.25 | 49.50 |
| PROLLS-24JAN | 159 | 0.80 | 49.50 |
| PAYROLLS-24FEB | 175 | 0.43 | 4.70 |
| PAYROLLS-24MAR | 194 | 1.97 | 49.50 |
| PAYROLLS-24APR | 171 | 1.82 | 49.50 |
| PAYROLLS-24MAY | 163 | 2.56 | 49.50 |
| PAYROLLS-24JUN | 193 | 1.10 | 49.50 |
| PAYROLLS-24JUL | 196 | 0.72 | 49.50 |
| PAYROLLS-24AUG | 237 | 0.23 | 49.50 |
| PAYROLLS-24SEP | 210 | 0.51 | 49.50 |
| PAYROLLS-24OCT | 185 | 1.84 | 24.50 |
| KXPAYROLLS-24NOV | 199 | 0.74 | 49.50 |
| KXPAYROLLS-24DEC | 214 | 0.75 | 49.50 |
| KXPAYROLLS-25JAN | 208 | 3.03 | 49.50 |
| KXPAYROLLS-25FEB | 146 | 0.60 | 49.50 |
| KXPAYROLLS-25MAR | 210 | 1.50 | 49.50 |
| KXPAYROLLS-25APR | 210 | 0.63 | 49.50 |
| KXPAYROLLS-25MAY | 245 | 0.75 | 49.50 |
| KXPAYROLLS-25JUN | 184 | 0.50 | 49.50 |
| KXPAYROLLS-25JUL | 210 | 0.62 | 49.50 |
| KXPAYROLLS-25AUG | 245 | 0.38 | 49.50 |
| KXPAYROLLS-25DEC | 447 | 0.60 | 12.00 |
| KXPAYROLLS-26JAN | 441 | 0.72 | 1.38 |
| KXPAYROLLS-26FEB | 420 | 0.84 | 1.68 |
| KXPAYROLLS-26MAR | 355 | 1.20 | 2.16 |
| KXPAYROLLS-26APR | 411 | 0.84 | 3.18 |
| KXPAYROLLS-26MAY | 419 | 0.72 | 2.10 |
| KXPAYROLLS-26JUN | 372 | 1.32 | 5.94 |
| KXPAYROLLS-26JUL | 406 | 2.52 | 5.40 |
| KXPAYROLLS-26AUG | 291 | 2.46 | 3.84 |
| KXPAYROLLS-26SEP | 391 | 1.92 | 4.32 |
| KXPAYROLLS-26OCT | 423 | 0.84 | 2.28 |
| KXPAYROLLS-26NOV | 418 | 1.02 | 3.42 |

### The last hour against the reported number

This is the table's first row. The ladder's last value before the release was on average 10.5 thousand below the reported number, with a median of 18.8 below. Its typical miss was 71 thousand either way.

### KXUSNFP

KXUSNFP covers 3 months, using the same rules under drop.

| KXUSNFP event | KXPAYROLLS event | Hours with both | Median level gap (thousands) |
| --- | --- | --- | --- |
| KXUSNFP-26APR03 | KXPAYROLLS-26MAR | 18 | 2.6 |
| KXUSNFP-26MAY08 | KXPAYROLLS-26APR | 77 | 18.2 |
| KXUSNFP-26JUN05 | KXPAYROLLS-26MAY | 40 | 9.9 |

| Spans | n | Level gap | Change gap | Same direction | Opposite | No change |
| --- | --- | --- | --- | --- | --- | --- |
| Hourly, all | 113 | 14.27 | 0.50 | 28 | 41 | 44 |
| Hourly, jumps of 2 or more | 2 | 12.86 | 3.43 | 0 | 1 | 1 |
| Daily, all | 14 | 17.55 | 5.05 | 6 | 8 | 0 |
| Daily, jumps of 20 or more | 0 | — | — | — | — | — |

**KXUSNFP is too thin to confirm anything.** The two ladders shared only 135 hours, about 14 thousand apart. When both moved, they moved opposite ways slightly more often than the same way. So KXUSNFP offers no check on the jobs ladder's changes, and there's nothing else to check them against.

### Found after the results: hours with no quote at all

**Found on 2026-12-07, after the first run, and adopted the same day** as the rule in section 3, from Kalshi data only, before any stock data was loaded.

**What happens.** The quote rules count a strike with no usable quote in 7 days as 0 if it was last at 5¢ or less, or was never quoted, and as 1 if it was last at 95¢ or more. When **no** open strike has a usable quote, every chance comes from those rules, and E says nothing about the market. For example:
- PROLLS-23JUL's strikes opened on Jun 7, 2023, but had no quote until Jul 8.
- So for 161 of its 247 trading hours with a value, every chance counted as 0.
- E read as −49.5 thousand: certain to be at or below the lowest strike, 0.

**How common.** 751 of the 10,532 trading hours with a value (7%), in 28 of the 42 events. Most events have just 1 such hour. Every count above 10 is in 2023 or 2024, except KXPAYROLLS-25JUL (35 hours). KXUSNFP has none.

| Event | Trading hours | With a value | No strike quoted | Some strike never quoted |
| --- | --- | --- | --- | --- |
| PROLLS-23MAR | 140 | 137 | 1 | 1 |
| PROLLS-23APR | 140 | 140 | 2 | 2 |
| PROLLS-23MAY | 140 | 138 | 1 | 1 |
| PROLLS-23JUN | 154 | 78 | 7 | 30 |
| PROLLS-23JUL | 294 | 247 | 161 | 199 |
| PROLLS-23AUG | 434 | 342 | 154 | 154 |
| PROLLS-23SEP | 448 | 362 | 85 | 85 |
| PROLLS-23DECB | 139 | 137 | 1 | 1 |
| PROLLS-24JAN | 161 | 159 | 1 | 3 |
| PAYROLLS-24MAR | 210 | 194 | 28 | 28 |
| PAYROLLS-24APR | 210 | 171 | 9 | 9 |
| PAYROLLS-24MAY | 245 | 163 | 22 | 22 |
| PAYROLLS-24JUN | 210 | 193 | 49 | 49 |
| PAYROLLS-24JUL | 210 | 196 | 1 | 1 |
| PAYROLLS-24AUG | 245 | 237 | 70 | 70 |
| PAYROLLS-24SEP | 210 | 210 | 70 | 70 |
| PAYROLLS-24OCT | 210 | 185 | 32 | 32 |
| KXPAYROLLS-24NOV | 217 | 199 | 1 | 1 |
| KXPAYROLLS-24DEC | 245 | 214 | 1 | 1 |
| KXPAYROLLS-25JAN | 210 | 208 | 1 | 1 |
| KXPAYROLLS-25FEB | 210 | 146 | 7 | 7 |
| KXPAYROLLS-25MAR | 210 | 210 | 5 | 5 |
| KXPAYROLLS-25APR | 210 | 210 | 1 | 1 |
| KXPAYROLLS-25MAY | 245 | 245 | 3 | 3 |
| KXPAYROLLS-25JUN | 203 | 184 | 1 | 1 |
| KXPAYROLLS-25JUL | 210 | 210 | 35 | 35 |
| KXPAYROLLS-25AUG | 245 | 245 | 1 | 1 |
| KXPAYROLLS-25DEC | 448 | 447 | 1 | 1 |

"Some strike never quoted" counts hours with a value where at least one strike counted as 0 only because it had never been quoted. It's nearly always the same hours.

**With those hours left without a value (the rule as adopted).** The script's second analysis:
- **The choices don't change.** Out-of-order hours are still dropped: hourly ratios are 4.21× and 3.64×, and daily ratios 11.42× and 9.04×. The sizes stay 2 and 20 thousand: 4.8% of hourly changes, and 34 of 37 events with 10 quiet days.
- **37 events are studied instead of 40.** PROLLS-23JUN, -23JUL and -23AUG fall short of 50% coverage, at 46%, 29% and 43%.
- **No event's median difference between the end rules reaches 20 thousand.**
- **The last hour against the reported number** (31 events): a mean of −17.9, a median of −38.9, and a mean absolute miss of 70.6 under the rule.

**CPI has the same pattern, on a smaller scale.** A Kalshi-only check after these results found 350 of 13,585 trading hours with a value (2.6%) in 27 of CPI's 54 eligible events. Leaving them out changes none of CPI's 42 studied events. CPI's code and rules are unchanged.

### Notes on how this was run

- **Two runs on 2026-12-07.** The second added the check above, and its as-written results matched the first line for line.
- **A third run on 2026-12-09,** after the rule was adopted, also checked that the app's own rule (`ladderAt` with `needsQuote`) gives every event exactly the values the second analysis uses, under each method. It held for all 40 events, and the output matched the second run line for line apart from one renamed heading: 37 of 42 studied.
- **Daily rows include holidays.** The app uses the stock's real trading days.
- **Events still open aren't measured.** That's KXPAYROLLS-26DEC; section 3's rule covers it while it trades.
