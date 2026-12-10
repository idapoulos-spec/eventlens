# Pre-registration: CPI and jobs surprises and the overnight move in stocks

**Status.** Written and committed on 2026-12-10, before any null simulation ran and before any stock price was loaded for this study. This file is never edited after that commit. Results, and any deviation from this plan with its date, go in [`surprise-study-results.md`](surprise-study-results.md). The commit that adds this file is the pre-registration.

**The question.** When a CPI or jobs number beats or misses what Kalshi's market expected just before the 8:30 AM release, how do stocks move from the prior close to the next open?

**What had been seen.** Only Kalshi data and the numbers BLS reported, as Kalshi settled them. No stock price, return, or correlation for any event.
- **The inventory** (section 1): each event's release, last valid hour, expected value, reported number and surprise.
- **KXCPI-26MAR, -26APR and -26MAY.** Their expected values came within 0.003 points of the reported number. Their expected value over the 72 hours before release, and their last books, were checked in the store. Each had stayed near that value for days, with the chances spread over several strikes, so the closeness isn't a leak or a stale quote.

**Decided with the user before this file (2026-12-10):**
- Raw returns for six pairings, and SPY-adjusted returns for QQQ on CPI and KRE on jobs. All 8 tests are under one Holm correction (section 3).
- The staleness cap (section 1).
- CI's run of the null simulations on this commit is the run of record (section 7).

**What to expect.**
- **The headline number is only part of each report.** Markets also react to core CPI, the unemployment rate, wages and revisions, and the surprise measures none of them.
- **Kalshi's expected value isn't a perfect expectation.** Over these events, the surprises had a standard deviation of 0.128 points for CPI and 82 thousand for jobs.
- **Only fairly strong links can be found** with 42 and 37 events (section 6): a correlation of about 0.4 for "Some evidence", and about 0.5 for "Clear link".
- **TLT is the likeliest to show a link, and SPY on jobs the least.** "No clear link" is a valid result.

## 1. Events and surprises

**Events.** The 42 CPI and 37 jobs events studied under [`kxcpi-rules.md`](kxcpi-rules.md) and [`kxpayrolls-rules.md`](kxpayrolls-rules.md), by name, in `lib/surprise/events.ts`. No event is ever added: KXCPI-26NOV, released 2026-12-10, isn't part of this study, and neither is any later event.

**The release** is 8:30 AM New York on the morning of the event's close, as limited by `closeBeforeRelease` (`lib/expected/releases.ts`). The close must fall in the half hour before 8:30 on a weekday, or the event has no surprise.

**The expected value E** is the page's own:
- **The rules:** the series' ladder rules (`LADDERS`, `lib/expected/ladders.ts`), with out-of-order hours dropped, and for jobs no value in an hour without any quote.
- **The hour:** the **last valid hour before 8:30**, the latest top of the hour with a value. Each hour's value uses books that ended by then, so the 8:00 mark uses nothing after 8:00.
- **The staleness cap:** that hour must be at or after 4:00 PM New York on the calendar day before the release. The prior close is never later than that, so E never comes from before the prior close, when part of the surprise would already be in the stock's starting price. After a weekend or holiday the cap is stricter than it needs to be. An event that fails the cap has no surprise, and it's counted.

**The reported number** is read in this order:
- Kalshi's expiration value, when it reads as a number and agrees with how every strike settled.
- Otherwise the strikes' results, when they pin it to one number.
- Past an end of the ladder without an exact value, there's no surprise.

**Surprise = reported − E,** in the series' unit: hundredths of a point of monthly CPI change (shown in points in the tables below), and thousands of jobs. Positive means hotter inflation or stronger hiring.

**Checks** (`lib/surprise/surprise.test.ts`):
- **Page equivalence:** for a settled CPI event and a settled jobs event, E and its hour equal the page's own (`loadEventAnalysis`) exactly.
- **Leak test:** changing or dropping every candle after the chosen hour leaves the surprise unchanged. Changing that hour's own candle changes it.

### The inventory, 2026-12-10

`scripts/surprise-inventory.ts` at `a065dbf`, from the store (the read-only role), Kalshi data only. Every event has a surprise.

| | CPI | Jobs |
| --- | --- | --- |
| Events with a surprise | 42 of 42 | 37 of 37 |
| E from an hour before 8:00 AM | 1 | 6 |
| Reported number from Kalshi's expiration value | 42 | 37 |
| Surprises above 0 / below 0 / exactly 0 | 23 / 18 / 1 | 23 / 14 / 0 |
| Mean, standard deviation | −0.009, 0.128 points | +22.8, 82.5 thousand |
| Smallest, largest | −0.324, +0.236 points | −150.4, +178.5 thousand |
| Largest leverage | 0.172 (CPI-22JUL) | 0.150 (KXPAYROLLS-26FEB) |

- **E from an earlier hour:**
  - CPI-22APR at 7:00.
  - PROLLS-24JAN and PAYROLLS-24JUN at 6:00.
  - PAYROLLS-24APR, PAYROLLS-24MAY and KXPAYROLLS-26AUG at 7:00.
  - PAYROLLS-24JUL at 9:00 PM the evening before, the oldest, 11.5 hours before the release.
- **Released on Good Friday,** when NYSE was closed: PROLLS-23MAR (2023-04-07) and KXPAYROLLS-26MAR (2026-04-03). They stay in (section 2).
- **KXCPI-26MAR's surprise is exactly 0,** so it counts as neither sign.
- **The minimum sample (section 5) is met for both series.**
- **Simulation fixture:** `REAL_DESIGN` in `lib/analytics/surprise-sim.ts` holds these surprises, rounded to 4 decimals in the series' unit (hundredths of a point for CPI).

**CPI** (points):

| Event | Release (New York) | Kalshi closed | E from | E | Reported | Surprise | Note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CPI-22MAR | 2022-04-12 Tue 08:30 | 08:25 | 04-12 Tue 08:00 | 1.0915 | 1.20 | 0.1085 |  |
| CPI-22APR | 2022-05-11 Wed 08:30 | 08:25 | 05-11 Wed 07:00 | 0.3235 | 0.30 | -0.0235 |  |
| CPI-22MAY | 2022-06-10 Fri 08:30 | 08:25 | 06-10 Fri 08:00 | 0.8045 | 1.00 | 0.1955 |  |
| CPI-22JUN | 2022-07-13 Wed 08:30 | 08:25 | 07-13 Wed 08:00 | 1.0815 | 1.30 | 0.2185 |  |
| CPI-22JUL | 2022-08-10 Wed 08:30 | 08:25 | 08-10 Wed 08:00 | 0.3240 | 0.00 | -0.3240 |  |
| CPI-22AUG | 2022-09-13 Tue 08:30 | 08:25 | 09-13 Tue 08:00 | -0.1355 | 0.10 | 0.2355 |  |
| CPI-22SEP | 2022-10-13 Thu 08:30 | 08:25 | 10-13 Thu 08:00 | 0.2865 | 0.40 | 0.1135 |  |
| CPI-22OCT | 2022-11-10 Thu 08:30 | 08:25 | 11-10 Thu 08:00 | 0.6900 | 0.40 | -0.2900 |  |
| CPI-22NOV | 2022-12-13 Tue 08:30 | 08:25 | 12-13 Tue 08:00 | 0.3000 | 0.10 | -0.2000 |  |
| CPI-22DEC | 2023-01-12 Thu 08:30 | 08:25 | 01-12 Thu 08:00 | -0.1105 | -0.10 | 0.0105 |  |
| CPI-23JAN | 2023-02-14 Tue 08:30 | 08:25 | 02-14 Tue 08:00 | 0.4625 | 0.50 | 0.0375 |  |
| CPI-23MAR | 2023-04-12 Wed 08:30 | 08:25 | 04-12 Wed 08:00 | 0.2250 | 0.10 | -0.1250 |  |
| CPI-23APR | 2023-05-10 Wed 08:30 | 08:25 | 05-10 Wed 08:00 | 0.4105 | 0.40 | -0.0105 |  |
| CPI-23DEC | 2024-01-11 Thu 08:30 | 08:25 | 01-11 Thu 08:00 | 0.2435 | 0.30 | 0.0565 |  |
| CPI-24MAR | 2024-04-10 Wed 08:30 | 08:25 | 04-10 Wed 08:00 | 0.2925 | 0.40 | 0.1075 |  |
| CPI-24APR | 2024-05-15 Wed 08:30 | 08:25 | 05-15 Wed 08:00 | 0.3740 | 0.30 | -0.0740 |  |
| CPI-24MAY | 2024-06-12 Wed 08:30 | 08:25 | 06-12 Wed 08:00 | 0.1160 | 0.00 | -0.1160 |  |
| CPI-24JUN | 2024-07-11 Thu 08:30 | 08:25 | 07-11 Thu 08:00 | 0.0455 | -0.10 | -0.1455 |  |
| CPI-24JUL | 2024-08-14 Wed 08:30 | 08:25 | 08-14 Wed 08:00 | 0.1760 | 0.20 | 0.0240 |  |
| CPI-24AUG | 2024-09-11 Wed 08:30 | 08:25 | 09-11 Wed 08:00 | 0.1670 | 0.20 | 0.0330 |  |
| CPI-24SEP | 2024-10-10 Thu 08:30 | 08:25 | 10-10 Thu 08:00 | 0.0965 | 0.20 | 0.1035 |  |
| KXCPI-24NOV | 2024-12-11 Wed 08:30 | 08:25 | 12-11 Wed 08:00 | 0.2930 | 0.30 | 0.0070 |  |
| KXCPI-24DEC | 2025-01-15 Wed 08:30 | 08:25 | 01-15 Wed 08:00 | 0.3745 | 0.40 | 0.0255 |  |
| KXCPI-25JAN | 2025-02-12 Wed 08:30 | 08:25 | 02-12 Wed 08:00 | 0.3170 | 0.50 | 0.1830 |  |
| KXCPI-25FEB | 2025-03-12 Wed 08:30 | 08:25 | 03-12 Wed 08:00 | 0.3055 | 0.20 | -0.1055 |  |
| KXCPI-25MAR | 2025-04-10 Thu 08:30 | 08:25 | 04-10 Thu 08:00 | 0.0715 | -0.10 | -0.1715 |  |
| KXCPI-25APR | 2025-05-13 Tue 08:30 | 08:25 | 05-13 Tue 08:00 | 0.2690 | 0.20 | -0.0690 |  |
| KXCPI-25MAY | 2025-06-11 Wed 08:30 | 08:25 | 06-11 Wed 08:00 | 0.1760 | 0.10 | -0.0760 |  |
| KXCPI-25JUN | 2025-07-15 Tue 08:30 | 08:29 | 07-15 Tue 08:00 | 0.2425 | 0.30 | 0.0575 |  |
| KXCPI-25JUL | 2025-08-12 Tue 08:30 | 08:29 | 08-12 Tue 08:00 | 0.2580 | 0.20 | -0.0580 |  |
| KXCPI-25AUG | 2025-09-11 Thu 08:30 | 08:25 | 09-11 Thu 08:00 | 0.3230 | 0.40 | 0.0770 |  |
| KXCPI-25SEP | 2025-10-15 Wed 08:30 | 08:29 | 10-15 Wed 08:00 | 0.3745 | 0.30 | -0.0745 |  |
| KXCPI-25DEC | 2026-01-13 Tue 08:30 | 08:29 | 01-13 Tue 08:00 | 0.3220 | 0.30 | -0.0220 |  |
| KXCPI-26JAN | 2026-02-13 Fri 08:30 | 08:29 | 02-13 Fri 08:00 | 0.2475 | 0.20 | -0.0475 |  |
| KXCPI-26FEB | 2026-03-11 Wed 08:30 | 08:29 | 03-11 Wed 08:00 | 0.2550 | 0.30 | 0.0450 |  |
| KXCPI-26MAR | 2026-04-10 Fri 08:30 | 08:25 | 04-10 Fri 08:00 | 0.9000 | 0.90 | 0.0000 |  |
| KXCPI-26APR | 2026-05-12 Tue 08:30 | 08:25 | 05-12 Tue 08:00 | 0.5975 | 0.60 | 0.0025 |  |
| KXCPI-26MAY | 2026-06-10 Wed 08:30 | 08:25 | 06-10 Wed 08:00 | 0.4995 | 0.50 | 0.0005 |  |
| KXCPI-26JUN | 2026-07-14 Tue 08:30 | 08:25 | 07-14 Tue 08:00 | -0.1375 | -0.40 | -0.2625 |  |
| KXCPI-26AUG | 2026-09-11 Fri 08:30 | 08:25 | 09-11 Fri 08:00 | 0.3560 | 0.40 | 0.0440 |  |
| KXCPI-26SEP | 2026-10-14 Wed 08:30 | 08:29 | 10-14 Wed 08:00 | 0.5740 | 0.60 | 0.0260 |  |
| KXCPI-26OCT | 2026-11-10 Tue 08:30 | 08:29 | 11-10 Tue 08:00 | 0.2815 | 0.40 | 0.1185 |  |

**Jobs** (thousands):

| Event | Release (New York) | Kalshi closed | E from | E | Reported | Surprise | Note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PROLLS-23MAR | 2023-04-07 Fri 08:30 | 08:25 | 04-07 Fri 08:00 | 229.500 | 236.0 | 6.500 | Good Friday (NYSE closed) |
| PROLLS-23APR | 2023-05-05 Fri 08:30 | 08:25 | 05-05 Fri 08:00 | 197.500 | 253.0 | 55.500 |  |
| PROLLS-23MAY | 2023-06-02 Fri 08:30 | 08:25 | 06-02 Fri 08:00 | 224.500 | 339.0 | 114.500 |  |
| PROLLS-23SEP | 2023-10-06 Fri 08:30 | 08:25 | 10-06 Fri 08:00 | 157.500 | 336.0 | 178.500 |  |
| PROLLS-23DECB | 2024-01-05 Fri 08:30 | 08:25 | 01-05 Fri 08:00 | 177.088 | 216.0 | 38.912 |  |
| PROLLS-24JAN | 2024-02-02 Fri 08:30 | 08:25 | 02-02 Fri 06:00 | 192.250 | 353.0 | 160.750 |  |
| PAYROLLS-24FEB | 2024-03-08 Fri 08:30 | 08:25 | 03-08 Fri 08:00 | 225.243 | 275.0 | 49.757 |  |
| PAYROLLS-24MAR | 2024-04-05 Fri 08:30 | 08:25 | 04-05 Fri 08:00 | 211.812 | 303.0 | 91.188 |  |
| PAYROLLS-24APR | 2024-05-03 Fri 08:30 | 08:25 | 05-03 Fri 07:00 | 222.600 | 175.0 | -47.600 |  |
| PAYROLLS-24MAY | 2024-06-07 Fri 08:30 | 08:25 | 06-07 Fri 07:00 | 172.937 | 272.0 | 99.063 |  |
| PAYROLLS-24JUN | 2024-07-05 Fri 08:30 | 08:25 | 07-05 Fri 06:00 | 193.890 | 206.0 | 12.110 |  |
| PAYROLLS-24JUL | 2024-08-02 Fri 08:30 | 08:25 | 08-01 Thu 21:00 | 170.320 | 114.0 | -56.320 |  |
| PAYROLLS-24AUG | 2024-09-06 Fri 08:30 | 08:25 | 09-06 Fri 08:00 | 155.125 | 142.0 | -13.125 |  |
| PAYROLLS-24SEP | 2024-10-04 Fri 08:30 | 08:25 | 10-04 Fri 08:00 | 147.555 | 254.0 | 106.445 |  |
| PAYROLLS-24OCT | 2024-11-01 Fri 08:30 | 08:25 | 11-01 Fri 08:00 | 135.185 | 12.0 | -123.185 |  |
| KXPAYROLLS-24NOV | 2024-12-06 Fri 08:30 | 08:25 | 12-06 Fri 08:00 | 236.000 | 227.0 | -9.000 |  |
| KXPAYROLLS-24DEC | 2025-01-10 Fri 08:30 | 08:25 | 01-10 Fri 08:00 | 185.308 | 256.0 | 70.692 |  |
| KXPAYROLLS-25JAN | 2025-02-07 Fri 08:30 | 08:25 | 02-07 Fri 08:00 | 220.140 | 143.0 | -77.140 |  |
| KXPAYROLLS-25FEB | 2025-03-07 Fri 08:30 | 08:25 | 03-07 Fri 08:00 | 132.375 | 151.0 | 18.625 |  |
| KXPAYROLLS-25MAR | 2025-04-04 Fri 08:30 | 08:25 | 04-04 Fri 08:00 | 136.625 | 228.0 | 91.375 |  |
| KXPAYROLLS-25APR | 2025-05-02 Fri 08:30 | 08:25 | 05-02 Fri 08:00 | 116.625 | 177.0 | 60.375 |  |
| KXPAYROLLS-25MAY | 2025-06-06 Fri 08:30 | 08:25 | 06-06 Fri 08:00 | 135.500 | 139.0 | 3.500 |  |
| KXPAYROLLS-25JUN | 2025-07-03 Thu 08:30 | 08:25 | 07-03 Thu 08:00 | 93.250 | 147.0 | 53.750 |  |
| KXPAYROLLS-25JUL | 2025-08-01 Fri 08:30 | 08:29 | 08-01 Fri 08:00 | 124.438 | 73.0 | -51.438 |  |
| KXPAYROLLS-25AUG | 2025-09-05 Fri 08:30 | 08:29 | 09-05 Fri 08:00 | 76.312 | 22.0 | -54.312 |  |
| KXPAYROLLS-25DEC | 2026-01-09 Fri 08:30 | 08:29 | 01-09 Fri 08:00 | 76.413 | 50.0 | -26.413 |  |
| KXPAYROLLS-26JAN | 2026-02-11 Wed 08:30 | 08:30 | 02-11 Wed 08:00 | 42.400 | 130.0 | 87.600 |  |
| KXPAYROLLS-26FEB | 2026-03-06 Fri 08:30 | 08:29 | 03-06 Fri 08:00 | 58.413 | -92.0 | -150.413 |  |
| KXPAYROLLS-26MAR | 2026-04-03 Fri 08:30 | 08:29 | 04-03 Fri 08:00 | 67.075 | 178.0 | 110.925 | Good Friday (NYSE closed) |
| KXPAYROLLS-26APR | 2026-05-08 Fri 08:30 | 08:29 | 05-08 Fri 08:00 | 61.000 | 115.0 | 54.000 |  |
| KXPAYROLLS-26MAY | 2026-06-05 Fri 08:30 | 08:29 | 06-05 Fri 08:00 | 85.650 | 172.0 | 86.350 |  |
| KXPAYROLLS-26JUN | 2026-07-02 Thu 08:30 | 08:29 | 07-02 Thu 08:00 | 118.875 | 57.0 | -61.875 |  |
| KXPAYROLLS-26JUL | 2026-08-07 Fri 08:30 | 08:29 | 08-07 Fri 08:00 | 70.475 | -23.0 | -93.475 |  |
| KXPAYROLLS-26AUG | 2026-09-04 Fri 08:30 | 08:29 | 09-04 Fri 07:00 | 39.125 | 162.0 | 122.875 |  |
| KXPAYROLLS-26SEP | 2026-10-02 Fri 08:30 | 08:29 | 10-02 Fri 08:00 | 79.388 | 29.0 | -50.388 |  |
| KXPAYROLLS-26OCT | 2026-11-06 Fri 08:30 | 08:29 | 11-06 Fri 08:00 | 71.275 | 165.0 | 93.725 |  |
| KXPAYROLLS-26NOV | 2026-12-04 Fri 08:30 | 08:29 | 12-04 Fri 08:00 | 100.963 | -6.0 | -106.963 |  |

"E from" is the last valid hour, New York time.

## 2. Outcomes

**Stocks:**
- **CPI:** TLT, QQQ and SPY.
- **Jobs:** TLT, KRE and SPY.

TLT, QQQ and KRE are the pairings from [the scoping report](../scoping/more-series.md), fixed before any stock data. SPY is the market-wide outcome.

**The return** is ln(next open ÷ prior close) × 100, from daily bars:
- **Prior close:** the close of the last session dated before the release date.
- **Next open:** the open of the first session dated on or after the release date. For a Good Friday release, that's the following Monday's.
- **Counted before any outcome,** from SPY's daily calendar alone:
  - the events whose release day wasn't a session;
  - the events whose session is the first of its month, when TLT usually goes ex-dividend.

**The adjusted return** (QQQ on CPI, KRE on jobs) is the return minus β̂ × SPY's return over the same window.
- **β̂** is the OLS slope, with an intercept, of the stock's overnight log returns, ln(open ÷ previous close), on SPY's. It uses the 250 sessions before the event's own, so nothing after the prior close.
- **Other release mornings stay in the window.** If the sector moves beyond its β on those mornings in the same direction as SPY, they raise β̂ a little and pull the adjusted slope toward 0, which is conservative.

**Price returns.** Twelve Data's daily bars are split-adjusted, and dividends aren't added back. An ex-dividend open falls by the payout. That shifts that event's return, but not in a way that depends on the surprise, so it adds noise without biasing the slope.

**Data (Stage 2).** `scripts/surprise-run.ts` fetches daily bars for SPY, TLT, QQQ and KRE from 2021-03-01 through 2026-12-04, the last release's session.
- One request per symbol: 4 credits, 12 seconds apart.
- The bars are held in memory only, never on disk or in the database.

**The run stops before any statistic** if any of these happens. These are the track record's rules for daily bars. Its rule for half-hour bars has no counterpart here, since only daily bars are used.
- a request fails;
- any session in SPY's daily calendar over the span lacks a symbol's daily bar;
- any symbol's open or close moves more than ±40% from the previous close;
- an event's prior close or next open is missing, or β̂ lacks a full window.

An aborted run doesn't count as the one run: the fetch is retried, then the run computes once. After 3 aborts on the same cause, the work stops and the user is asked.

## 3. Hypotheses

Eight tests, one Holm family. Each predicts the sign of the slope of the outcome on the surprise.

| # | Test | Series | Outcome | Predicted slope | Why |
| --- | --- | --- | --- | --- | --- |
| 1 | `cpi:TLT` | CPI | TLT | negative | Hotter inflation pushes long-term yields up, which lowers long bond prices |
| 2 | `cpi:QQQ` | CPI | QQQ | negative | Higher rates weigh on growth stocks (scoping report) |
| 3 | `cpi:SPY` | CPI | SPY | negative | Higher expected policy rates lower what stocks are worth |
| 4 | `cpi:QQQ-adjusted` | CPI | QQQ − β̂·SPY | negative | They weigh *most* on growth stocks (scoping report): QQQ falls more than its usual link to the market implies |
| 5 | `payrolls:TLT` | Jobs | TLT | negative | Strong hiring pushes yields up |
| 6 | `payrolls:KRE` | Jobs | KRE | positive | Regional banks' lending income and loan losses depend on rates and jobs (scoping report) |
| 7 | `payrolls:SPY` | Jobs | SPY | either (two-sided) | Strong hiring is good news for growth and bad news for rates, and which wins has changed over time |
| 8 | `payrolls:KRE-adjusted` | Jobs | KRE − β̂·SPY | positive | The banks' own channel, beyond the market's move |

**Why raw returns, and why adjust only QQQ and KRE:**
- **A surprise moves the whole market,** so SPY's move is part of the effect rather than noise to remove. SPY is measured directly as test 3 and test 7.
- **The adjusted tests ask a different, pre-stated question about the equity sectors:** did they move beyond their usual link to the market?
- **TLT isn't adjusted.** A bond fund's link to SPY changed sign around 2022, and on these mornings both react to the same news.

## 4. The statistic and the test

`lib/analytics/surprise-stats.ts`, `scoreSurpriseStudy`:
- **Statistic:** the OLS slope of the outcome on the surprise, with an intercept, across one series' events. Each event is its own cluster: events are a month apart, and their windows don't overlap.
- **Test:** a wild bootstrap with the null imposed (restricted residuals), Webb's six-point weights (one per event), and heteroskedasticity-robust studentization. This is `slopeTest` from `lib/analytics/track-record-stats.ts` with one cluster per event, checked against brute-force refits for continuous surprises in `surprise-stats.test.ts`.
- **Draws:** p = (1 + draws at least as extreme) / (1 + valid draws).
  - 999 draws. When p < 0.10, it's recomputed with 19,999 draws from a separate stream, and that p is used.
  - Weights come from `seededRng("surprise:<test>:<events>:<draws>")`, with `:refined` after the test's id for the 19,999 draws. So the same data always gives the same p.
- **Intervals:** the 95% interval inverts the same test. p is two-sided.
- **Holm** over the 8 p-values (`holm`, `lib/analytics/multiple-testing.ts`). A series below the minimum sample has no p-values, and its tests leave the family.

**Reported for each test, not used in the verdict:**
- the slope per 0.1 point of CPI or per 100 thousand jobs (in percentage points of return), with its 95% interval;
- the correlation;
- the smallest and largest slope with one event left out;
- the mean outcome after positive and after negative surprises, each only with at least 8 events;
- the detectable slope (section 6).

## 5. Minimum sample and verdicts

**Minimum sample, per series.** All three must hold:
- at least **25** events with a surprise and every outcome;
- at least **8** positive and **8** negative surprises;
- no event with a leverage above **0.5** in the regression on the surprise.

Below any of them, every test of that series is **"Not enough events"**.

**Verdicts,** per test, the first that applies:

| Verdict | Requires |
| --- | --- |
| **Not enough events** | The series is below the minimum sample. |
| **Clear link** | Holm-adjusted p < 0.05, and the slope has the predicted sign. For test 7, either sign, and the wording names it. |
| **Some evidence** | p < 0.05 and the predicted sign. The 95% interval inverts the same test, so it normally leaves out 0 on that side exactly then, but the verdict uses p. The wording adds that it isn't corrected for testing 8 pairings. |
| **No clear link** | Everything else. If the slope goes against the prediction with p < 0.05, the wording adds: "It moved the opposite way from the hypothesis." |

**The false rates when there's no link,** and why:
- **A false "Some evidence" or better** happens at most 2.5% of the time for a directional test (the two-sided 5% test, counted on one side only), and 5% for test 7.
- **A false "Clear link"** anywhere among the 8 happens at most 5% of the time, whatever the dependence between them. That's Holm's guarantee.
  - 5% is the conventional level for a family of hypotheses stated in advance on economic grounds.
  - The track record used 1% for a different claim: that a trading signal works.
- **"Some evidence" isn't corrected.** With no link anywhere, some test among 8 shows it more often than any one test does, and the null simulations report how often. That's why its wording says so.

## 6. Smallest detectable effect

**The table.** The smallest correlation between surprise and outcome found with 80% power. It's also the slope measured in standard deviations of the outcome per standard deviation of the surprise.
- **The formula:** k = (t₁₋α/₂ + t₀.₈₀) × √(inflation ÷ (n − 2)) with n − 2 degrees of freedom, and the correlation is k ÷ √(1 + k²). This is `detectableCorrelation`, and `surprise-stats.test.ts` reproduces the table.
- **"Inflation"** is how much heavy tails and big moves after big surprises inflate the slope's variance.
- **Each cell** gives "Some evidence" (α = 0.05) / "Clear link" in Holm's worst case (α = 0.05 ÷ 8).

| Events | Inflation 1 | Inflation 1.5 |
| --- | --- | --- |
| 25 (the minimum) | 0.52 / 0.63 | 0.60 / 0.70 |
| 30 | 0.48 / 0.58 | 0.56 / 0.66 |
| 37 (jobs) | 0.44 / 0.54 | 0.51 / 0.61 |
| 42 (CPI) | 0.41 / 0.51 | 0.49 / 0.59 |

**With the real data,** each test also states its detectable slope, at both verdicts: (t₁₋α/₂ + t₀.₈₀) × the slope's own heteroskedasticity-robust standard error (HC1), with n − 2 degrees of freedom. "Clear link" uses Holm's worst case for the family's actual size (α = 0.05 ÷ the number of tests in it). The null simulations report power at true correlations of about 0.3, 0.4 and 0.5 next to it.

## 7. Null simulations

**The files** each run as their own CI job:
- `lib/analytics/surprise-sim.ts`: the worlds.
- `surprise-null.sim.test.ts`: N1, N2 and power.
- `surprise-null-market.sim.test.ts`: N3.

**Development.**
- **Timing:** development seeds 9,290,000–9,290,009, printing time only, never a rate or a verdict.
- **The worlds' unit test** (`surprise-sim.test.ts`): seeds from 9,289,100 on, checked from the worlds' returns alone.

**The worlds.** A daily calendar of overnight returns for SPY, TLT, QQQ and KRE:
- **The calendar:** 250 sessions before the first "month", so the first release's β̂ has a full window. Each series' releases come 21 sessions apart: jobs 1 session into each 21-session "month", CPI 8 sessions in, so they never share a morning.
- **Ordinary sessions:**
  - SPY has an overnight standard deviation of 0.5%.
  - QQQ is 1.15 × SPY plus its own 0.35%, and KRE is 1.2 × SPY plus its own 0.7%.
  - TLT is −0.3 × SPY until halfway through the calendar and +0.3 × SPY after, plus its own 0.4%. That's like the change in how stocks and bonds moved together in 2022.
  - Every shock is a Student t with 4 degrees of freedom.
- **Release mornings are noisier:** every standard deviation is multiplied by 1.5 × √((1 + z²) / 2), with z the surprise divided by the series' standard deviation across its events. So bigger surprises bring bigger moves both ways.
- **β̂ is estimated as the real run does,** from the 250 simulated sessions before each event.
- **A link** shifts a release morning's outcome by an amount that gives about the stated correlation against an average release morning's noise.
- **SPY's link reaches QQQ and KRE only through their β.** So their adjusted outcomes are null unless a link is set for them.

**The settings:**
- **N1, the real design with no link.** The surprises are the inventory's (`REAL_DESIGN`), and no outcome depends on them. 20,000 runs, seeds 9,300,000–9,319,999. All 8 tests are null.
- **N2, the minimum sample with no link.** 25 events per series, with surprises from a Student t with 3 degrees of freedom. They're redrawn until each sign has at least 8 and no leverage is above 0.5.
  - 20,000 runs. The design seeds are 9,400,000–9,419,999 and the world seeds 9,450,000–9,469,999.
  - All 8 tests are null.
- **N3, the market moves and the sectors only follow it.** The real design, with SPY's and TLT's correlation with the surprise at about −0.4 for CPI, and +0.4 (SPY) and −0.4 (TLT) for jobs. QQQ and KRE move only through β.
  - 20,000 runs, seeds 9,500,000–9,519,999.
  - Tests 4 and 8 are null, and the other six have links. This checks that β̂'s estimation error doesn't produce false adjusted findings.
- **Power, reported without a bar.** The real design with CPI and TLT at a correlation of about −0.3, −0.4 and −0.5, and every other test null.
  - 2,000 runs each, seeds 9,600,000 + 10,000·k + r, with k = 0, 1, 2 in that order.
  - Reported next to the mean stated detectable slope.

The bootstrap's weights are the scoring's own fixed streams (section 4), the same in every run.

**Bars,** fixed here:

| Applies to | Bar | Nominal |
| --- | --- | --- |
| Each null directional test: false "Some evidence" or better | at most **2.9%** | 2.5% |
| Test 7 when null: false "Some evidence" or better | at most **5.5%** | 5% |
| A setting's null tests together: any false "Clear link" | at most **5.5%** | at most 5% (Holm) |

- **Where they apply:** in N1 and N2 to all 8 tests, and in N3 to tests 4 and 8.
- **Also checked:** no run of N1, N2 or N3 falls below the minimum sample.
- **Why these bars:** with 20,000 runs, one Monte Carlo standard error is 0.11 points at 2.5% and 0.15 at 5%. Each bar is more than 3 standard errors above nominal. So a test exactly at nominal fails a given bar less than 0.1% of the time, and fails any of the 21 bars about 0.6% of the time. A test 20% too liberal would usually fail.
- **Reported without a bar:**
  - how often any null test shows "Some evidence" or better;
  - each test's rate of a slope against the prediction with p < 0.05;
  - its rate of any two-sided p < 0.05.

**Timing** on the development seeds, on an Apple-silicon Mac:

| Setting | Per run | Runs | About |
| --- | --- | --- | --- |
| N1 | 12 ms | 20,000 | 4 min |
| N2 | 7 ms | 20,000 | 2.5 min |
| N3 | 26 ms | 20,000 | 8.5 min |
| Power | 11–13 ms | 6,000 | 1.2 min |

- **The split:** `surprise-null` is about 8 minutes and `surprise-null-market` about 9. CI's runners may be slower, still well inside each job's 45 minutes and each test's 40.
- **Why two files:** together they would have run past the 12 minutes the plan allowed one file.

**Run once.**
- **The run of record** is CI's run of the two files on this commit, with these seeds, at the user's decision on 2026-12-10. The Mac has slept during long local runs before, so there's no full local run.
- **Later CI runs** repeat the same seeds and should give the same figures, but only this commit's run is the record.
- **Reporting:** rates are given with their count, one Monte Carlo standard error, and a 95% Wilson range.
- **A missed bar** is disclosed with its date in the results file, and nothing is re-tuned or re-run.

## 8. What is saved and shown (Stage 2, after the user approves)

**The run.**
- The real run happens once, with `scripts/surprise-run.ts`. Its logs show counts and dates only.
- It writes the frozen file `lib/surprise/results-v1.json`. It holds:
  - the prereg and code commits, and the run date;
  - the requests and each symbol's bar count;
  - the counts from section 2: release days that weren't sessions, and first sessions of a month;
  - each series' sample (events, unscored, signs, largest leverage, any shortfall);
  - for each test: events, slope with its 95% interval, correlation, p, Holm p, draws, detectable slopes, the leave-one-out range, mean outcomes after positive and negative surprises, the verdict, and whether it moved the opposite way.
- **No stock price, price series, per-event return or per-event sign** goes into any committed file, results file, log, test fixture, database table, UI or screenshot. A test pins the file's hash and checks that it holds no per-event stock number.

**Where results appear** is decided with the user at the Stage 2 review. Whatever is shown:
- "No clear link" is shown plainly.
- The scope is stated: these events, these stocks, the prior close to the next open.
- "Some evidence" says it isn't corrected for testing 8 pairings.
- The experimental signal stays Fed-only and frozen, and non-Fed markets keep the muted signal panel.
