# Pre-registration: the experimental signal's track record

**Status.** Written and committed on 2026-12-01, before any null simulation or real-data replay ran. This file is never edited after that commit. Results, and any deviation from this plan with its date, go in [`signal-track-record-results.md`](signal-track-record-results.md). The commit that adds this file is the pre-registration.

**The question.** If the experimental signal (Leans Buy / Hold / Leans Sell, v0.17.0) had been running at each past moment around Fed decisions, using only what was known then, would its leans have been right more often than chance?

**What to expect.** The frozen signal rarely leans. In v0.17.0's worst-case simulations it leaned in 0 of 1,500 windows with no relationship, in 3–5% with a Kalshi-first lead alone, and in 52% only with a lead plus a same-hour link. In the v0.17.0 live check every real view held. The likely verdict is "Not enough history yet", and that's a valid result.

## 1. What is frozen

The signal is `lib/analytics/signal.ts` exactly as tagged in v0.17.0 (commit `ae0d7f9`): rules S1–S10, the Kalshi-first lead requirement, and the cap at the card's badge. Nothing it reads may change on this branch. These are the 27 files it imports, directly or indirectly, with their v0.17.0 blob hashes. `git diff v0.17.0 -- <these files>` was empty when this file was committed.

| File | Blob at v0.17.0 |
| --- | --- |
| `lib/analytics/changes.ts` | `bd42adb89580` |
| `lib/analytics/correlation-test.ts` | `76ced630a747` |
| `lib/analytics/correlation.ts` | `64d8880881c6` |
| `lib/analytics/event-study.ts` | `54e4248d48e4` |
| `lib/analytics/event-tests.ts` | `6fdaa366a972` |
| `lib/analytics/evidence.ts` | `09fe127db61d` |
| `lib/analytics/fragility.ts` | `92f8ad3d0c25` |
| `lib/analytics/inference.ts` | `1d8bd6960f97` |
| `lib/analytics/lead-lag.ts` | `e3e262e01292` |
| `lib/analytics/market-model.ts` | `b9f21d82c34b` |
| `lib/analytics/multiple-testing.ts` | `e4462fda3ca2` |
| `lib/analytics/panel.ts` | `aa672d7d1a34` |
| `lib/analytics/power.ts` | `4857e124fff5` |
| `lib/analytics/probability.ts` | `8a3c108d903b` |
| `lib/analytics/random.ts` | `07bf4a741f60` |
| `lib/analytics/regression.ts` | `a9482a980a15` |
| `lib/analytics/research.ts` | `18626637c6dd` |
| `lib/analytics/rolling.ts` | `bb750c4f14b3` |
| `lib/analytics/sample.ts` | `0a365f93e7bd` |
| `lib/analytics/signal.ts` | `b88d324c28a5` |
| `lib/analytics/steps.ts` | `550b4375f90b` |
| `lib/analytics/t-distribution.ts` | `131005a39570` |
| `lib/analytics/types.ts` | `081c02ad0c59` |
| `lib/analytics/wild-bootstrap.ts` | `572bed2d95f8` |
| `lib/format.ts` | `06a96f4e6e56` |
| `lib/market-data/session.ts` | `381ebf717666` |
| `lib/market-data/types.ts` | `29cafcd6ddec` |

The page functions the replay reuses to load data are also unchanged since v0.17.0: `lib/expected/*`, `lib/history/rows.ts`, `lib/history/window.ts`, and `lib/market-data/benchmark-series.ts`.

**If a bug turns up in the signal,** the work stops and the user is told. It is not fixed on this branch.

## 2. Data

**Kalshi.** The store (Neon, read with the read-only `eventlens_app` role) holds 40 Fed decision events (`KXFEDDECISION-…` and the legacy `FEDDECISION-…`) with their hourly candles. The replay never writes to the database.

**Meeting periods.** Each event is the front meeting from the previous stored decision until its own decision. Its decision time is its first outcome's close (`firstCloseOf`, after which E isn't defined). The first stored event, FEDDECISION-23MAY, starts no period because the meeting before it isn't stored. A stored decision more than 70 days after the previous one would start no period either; none is.

**Included periods: the 29 whose decision was on or before 2026-11-30,** from FEDDECISION-23JUN (2023-05-03 → 2023-06-14) to KXFEDDECISION-26OCT (2026-09-16 → 2026-10-28). KXFEDDECISION-26DEC and later are left out. No period or event is ever added.

**Inventory** (`scripts/track-record-inventory.ts`, run 2026-11-30 from Kalshi data only, with no stock price read):
- **Trading hours** are the top-of-hour rows from 10:00 to 16:00 New York time.
- **May lean** counts hours where the frozen signal could lean at all: a Kalshi move within reach of the jump size.
- **Runs** count back-to-back may-lean hours, but only hours whose 90-day window holds at least 8 sessions of E.

| Event | Period (as-of) | Outcomes mapped | Trading hours | E usable in period | E usable, 90 days before | Hours that may lean | Of them, ≥ 8 sessions of E | Runs of those |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FEDDECISION-23JUN | 2023-05-03 → 2023-06-14 | 5 of 5 | 203 | 200 (99%) | 0 of 435 | 50 | 39 | 14 |
| FEDDECISION-23JUL | 2023-06-14 → 2023-07-26 | 5 of 5 | 196 | 194 (99%) | 1 of 434 | 18 | 12 | 4 |
| FEDDECISION-23SEP | 2023-07-26 → 2023-09-20 | 5 of 5 | 273 | 271 (99%) | 0 of 427 | 26 | 15 | 6 |
| FEDDECISION-23NOV | 2023-09-20 → 2023-11-01 | 5 of 5 | 210 | 193 (92%) | 0 of 434 | 49 | 32 | 9 |
| FEDDECISION-23DEC | 2023-11-01 → 2023-12-13 | 5 of 5 | 203 | 182 (90%) | 0 of 441 | 2 | 0 | 0 |
| FEDDECISION-24JAN | 2023-12-13 → 2024-01-26 | 5 of 5 | 203 | 0 (0%) | 0 of 440 | 0 | 0 | 0 |
| FEDDECISION-24JAN31 | 2024-01-26 → 2024-01-31 | 5 of 5 | 21 | 21 (100%) | 201 of 424 | 0 | 0 | 0 |
| FEDDECISION-24MAR20 | 2024-01-31 → 2024-03-20 | 5 of 5 | 238 | 237 (100%) | 0 of 419 | 8 | 2 | 1 |
| FEDDECISION-24MAY | 2024-03-20 → 2024-05-01 | 5 of 5 | 203 | 201 (99%) | 0 of 421 | 16 | 9 | 4 |
| FEDDECISION-24JUN | 2024-05-01 → 2024-06-12 | 4 of 4 | 203 | 202 (100%) | 3 of 435 | 4 | 0 | 0 |
| FEDDECISION-24JUL | 2024-06-12 → 2024-07-31 | 5 of 5 | 231 | 231 (100%) | 10 of 434 | 8 | 6 | 2 |
| FEDDECISION-24SEP | 2024-07-31 → 2024-09-18 | 5 of 5 | 238 | 237 (100%) | 7 of 427 | 118 | 98 | 27 |
| FEDDECISION-24NOV | 2024-09-18 → 2024-11-07 | 5 of 5 | 252 | 251 (100%) | 5 of 434 | 94 | 77 | 23 |
| KXFEDDECISION-24DEC | 2024-11-07 → 2024-12-18 | 5 of 5 | 196 | 196 (100%) | 26 of 440 | 59 | 51 | 19 |
| KXFEDDECISION-25JAN | 2024-12-18 → 2025-01-29 | 5 of 5 | 182 | 182 (100%) | 3 of 440 | 5 | 3 | 1 |
| KXFEDDECISION-25MAR | 2025-01-29 → 2025-03-19 | 5 of 5 | 238 | 238 (100%) | 3 of 412 | 15 | 9 | 4 |
| KXFEDDECISION-25MAY | 2025-03-19 → 2025-05-07 | 5 of 5 | 238 | 238 (100%) | 3 of 414 | 74 | 66 | 22 |
| KXFEDDECISION-25JUN | 2025-05-07 → 2025-06-18 | 5 of 5 | 203 | 203 (100%) | 2 of 435 | 8 | 2 | 2 |
| KXFEDDECISION-25JUL | 2025-06-18 → 2025-07-30 | 5 of 5 | 196 | 196 (100%) | 2 of 434 | 42 | 19 | 6 |
| KXFEDDECISION-25SEP | 2025-07-30 → 2025-09-17 | 5 of 5 | 238 | 238 (100%) | 3 of 427 | 70 | 51 | 18 |
| KXFEDDECISION-25OCT | 2025-09-17 → 2025-10-29 | 5 of 5 | 210 | 210 (100%) | 213 of 431 | 10 | 10 | 5 |
| KXFEDDECISION-25DEC | 2025-10-29 → 2025-12-10 | 5 of 5 | 203 | 203 (100%) | 400 of 441 | 53 | 53 | 21 |
| KXFEDDECISION-26JAN | 2025-12-10 → 2026-01-28 | 5 of 5 | 224 | 224 (100%) | 344 of 440 | 13 | 13 | 6 |
| KXFEDDECISION-26MAR | 2026-01-28 → 2026-03-18 | 5 of 5 | 238 | 238 (100%) | 419 of 419 | 19 | 19 | 7 |
| KXFEDDECISION-26APR | 2026-03-18 → 2026-04-29 | 5 of 5 | 203 | 203 (100%) | 421 of 421 | 1 | 1 | 1 |
| KXFEDDECISION-26JUN | 2026-04-29 → 2026-06-17 | 5 of 5 | 238 | 238 (100%) | 434 of 435 | 3 | 3 | 2 |
| KXFEDDECISION-26JUL | 2026-06-17 → 2026-07-29 | 5 of 5 | 196 | 196 (100%) | 429 of 434 | 62 | 62 | 20 |
| KXFEDDECISION-26SEP | 2026-07-29 → 2026-09-16 | 5 of 5 | 238 | 238 (100%) | 420 of 427 | 66 | 66 | 24 |
| KXFEDDECISION-26OCT | 2026-09-16 → 2026-10-28 | 5 of 5 | 210 | 210 (100%) | 427 of 427 | 59 | 59 | 23 |
| **All 29** | 2023-05-03 → 2026-10-28 | | 6125 | 5871 (96%) | | 952 | 777 | 271 |

25 of the 29 meetings have at least one run.

**Two things the table shows:**
- **Events before mid-2025 have short windows.** Through KXFEDDECISION-25SEP, an event opens around the previous decision, so its 90-day window holds only the current period's E. Early moments then have fewer than 8 sessions, and the signal holds (S2). The page would behave the same way.
- **FEDDECISION-24JAN has no usable E,** and FEDDECISION-24JAN31 covers only 5 days. Both are the January 2024 meeting.

**Plausible signals,** from Kalshi data and v0.17.0's simulated lean rates only:

| v0.17.0 lean rate | Onsets, 6 stocks (runs × 6 × rate) | Distinct onset hours (runs × rate to runs × (1 − (1 − rate)⁶)) |
| --- | --- | --- |
| no link (0 of 1,500) | 0 | 0–0 |
| lead only, 90 days (3 of 100) | 49 | 8–45 |
| lead only, 180 days (5 of 100) | 81 | 14–72 |
| lead + same hour (52 of 100) | 846 | 141–268 |

**Stocks.** The six watchlist stocks, QQQ, TLT, JPM, KRE, XLF, and NVDA, against SPY. No stock history is stored: Stage 2 fetches it from Twelve Data during the run and holds it in memory only, never on disk or in the database.

**What Stage 2 fetches.** For each of the 7 symbols:
- **30-minute bars** from 2023-01-23 (100 days before the first period) through the 8th session after 2026-10-28, paged by `end_date`, 3 requests per symbol.
- **Daily bars** over the same span, 1 request.

That's about 28 credits, paced at no more than 8 a minute. The inventory confirmed that the free plan serves 30-minute bars back to 2022-10-25 for all 7 symbols: 130 bars each for 2022-10-25 to 2022-11-07.

**Splits and dividends.** Intraday bars are put on the daily bars' split-adjusted basis by the page's own `adjustIntradayForSplits` (NVDA split 10-for-1 on 2024-06-10). Returns are price returns, so dividends aren't added back. That's a limitation shared by the stock and SPY, and it doesn't depend on the lean.

**The run stops before any statistic** if any of these happens:
- a request fails;
- any session in SPY's daily calendar over the span lacks a symbol's daily bar;
- a symbol's 30-minute bars on a session don't run from 10:00 to SPY's last bar that session (16:00, or 13:00 on an early close) with none missing;
- after the split adjustment, any bar-to-bar move exceeds ±40%.

An aborted run doesn't count as the one run: the fetch is retried, then the run computes once. After 3 aborts on the same gap, the work stops and the user is asked.

## 3. The replay

**Moments.**
- For each stock, every top-of-hour row in each period is a moment.
- The decision is made at the **as-of time**: the row's time plus 5 minutes, the earliest the page could have shown that row.
- A moment belongs to the period whose [previous decision, decision) span holds its as-of time, and it reads that period's front event.

**The signal at a moment** is computed exactly as the page computes it on its defaults (`lib/analytics/track-record.ts`, `signalAt`):
- 90-day window, hourly, market-adjusted returns, SPY as the benchmark;
- the event's expected rate change E in bp, with the default jump size of 0.5 bp;
- 999 draws everywhere.

The path is `panelCore`, then the card's badge (`evidenceRating`, with the leave-one-out check when the primary test is significant), then `secondarySignalCheckSteps`, then `signalDecision`. Only what the rules need is computed. When the primary test isn't significant, the badge is Not enough data or No clear link, both below Moderate, so S7 holds either way and the detectable size isn't computed. A test checks label and rule against the page's full panel path on seeds that reach S4, S6, S7, and S10.

**The prefilter.** A lean needs Kalshi's recent move, as shown, to reach the jump size (S8, S9). So a moment is fully computed only when the sum of |ΔE| over every slot a lead of 1–3 hours could count is at least 0.5 bp less the rounding slack (0.05 bp + 1e-9). Every other moment is Hold. It is checked never to miss a lean on 5,000 hand-made cases, and in the simulations against computing every hour (§7).

**Onsets.** A lean is scored only at its onset: the first hour it appears after Hold or after the opposite lean, within a period and a stock. Later hours of the same run aren't new signals. The period's first moment counts as following a Hold. If an outcome market is listed during a period, its rows apply from its listing time on (a segment), and a lean running across that boundary is still one onset.

**Point in time.**
- Every input is cut at the as-of time: rows and SPY closes from bars settled by then, E from candles ending by then, the 90-day window, and the market model.
- An event's outcomes are mapped from the markets listed by the decision time only.
- `lib/track-record/replay.test.ts` checks this two ways:
  - **Page equivalence:** at a decision time, the replay's rows, window, and SPY closes equal the page's frozen as-of analysis (`loadEventAnalysis` with `asOf`) element for element.
  - **Leak test:** with every candle after t changed or dropped, an outcome listed after t that would break the mapping, and every stock and SPY bar after t changed, the panel input and the signal at t stay deep-equal, the moments up to t are unchanged, and the outcome after t does change.

## 4. Outcome and scoring

**Outcome**, at horizons h = 1 and 5 trading sessions: ln(stock exit ÷ stock entry) − β̂ × ln(SPY exit ÷ SPY entry).
- **Entry** is the close of the first 30-minute bar ending after the as-of time, for both the stock and SPY.
  - **Closing-hour rule:** if no bar ends after the as-of time within that session, entry is the close of the next session's first bar.
  - A check refuses any entry at or before its decision.
- **Exit** is the last 30-minute close at or before the entry bar's New York clock time, h sessions after the entry's session, so the hold is a full h sessions.
- **β̂** is the window's market-model beta at the decision. Alpha is left out, because an hourly intercept scaled to days is mostly noise. Drift is handled by baseline (a).
- **Unscored onsets.** An onset without a stock or SPY bar at either end, at either horizon, isn't scored. It's counted and reported.

**Right or wrong.** A lean is right when the sign of its outcome matches the lean. A return of exactly zero counts as wrong. Hold isn't scored. The results report the Hold rate (the share of all moments) and which rule decided among the computed moments.

**Clusters** are the front meetings (the event tickers), with all six stocks pooled. An **onset hour** is the Kalshi-side moment (event, hour): one Kalshi move can set off onsets in several stocks at once.

**Baselines and statistics,** per horizon (`lib/analytics/track-record-stats.ts`):
- **(a) A random lean with the same mix of Buy and Sell, at the same moments.** With d = ±1 the lean and s = ±1 the outcome's sign, the hit rate is (1 + mean(d·s))/2 and the random lean's is C = (1 + d̄·s̄)/2. The **edge** is hit rate − C = cov(d, s)/2, the slope of s on d times var(d)/2. So stocks that beat SPY overall, with leans mostly Buy, earn no edge.
  - **Test:** a wild cluster bootstrap by meeting, with the null imposed (restricted residuals), Webb's six-point weights, and cluster-robust studentization. This is the meeting-level form of a sign flip. It replaces the per-signal sign-permutation in the original request, because onsets in a meeting share moves and overlapping windows; in v0.7, a shuffle that ignored such dependence rejected 6.5–11% at a 5% level.
- **(b) Always Hold,** whose return is 0. The statistic is the mean outcome in the lean's direction (mean of d × outcome), tested the same way.
- **Draws:** p = (1 + draws at least as extreme) / (1 + valid draws), with 999 draws. When p < 0.10, it's recomputed with 19,999 draws from a separate stream, and that p is used. Weights come from `seededRng("track-record:<test>:h<h>:<meetings>:<draws>")`, with `:refined` added for the 19,999 draws.
- **Intervals:** the 95% intervals invert the same tests. The hit rate's interval is C plus the edge's interval, so it leaves out C exactly when p < 0.05.
- **Holm** over the two horizons' edge p-values.

## 5. Minimum sample and verdicts

**Minimum sample.** All four must hold, counting scored onsets:
- at least **30 onsets**,
- from at least **15 distinct onset hours**,
- in at least **8 meetings**,
- with at least **5 each way** (Buy and Sell).

Below any of them, the verdict is **"Not enough history yet"**. The results then show only the counts and "X of N were right" at each horizon, with no p-value or interval.

**Verdicts.** The first that applies, from the top:

| Verdict | Requires |
| --- | --- |
| **Holds up so far** | At either horizon: the edge is above 0 with a **Holm-adjusted p < 0.01**, and at that same horizon the mean outcome in the lean's direction is above 0 with p < 0.05 (its 95% interval above 0). |
| **Some evidence** | At either horizon, the edge is above 0 with unadjusted p < 0.05. |
| **No evidence it works** | Everything else. If either horizon has the edge below 0 with p < 0.05, the wording adds: "It was wrong more often than chance at <h> trading session(s)." |

**Why these cutoffs.**
- Under the null, "Some evidence" or better happens at most 2 × 2.5% = 5.0% of the time: two horizons, each counted only on the right side.
- "Holds up so far" needs the smaller p under 0.5%, so at most 2 × 0.25% = 0.5%.
- With a Holm-adjusted p < 0.05, "Holds up so far" could happen up to 2.5% of the time, which would break the 1% bar.

## 6. Smallest detectable edge

The edge's standard error is roughly 0.5 × √(design effect / n). The design effect is how much clustering inflates the variance. The smallest edge detected with 80% power at each verdict's level is (t₍G−1₎ critical value + t₍G−1₎ at 0.80) × that standard error. Each cell below shows "Some evidence" / "Holds up so far" in hit-rate points:

| Onsets | Meetings | Design effect 1 | 2 | 4 |
| --- | --- | --- | --- | --- |
| 30 | 8 | 30 / 45 | 42 / 64 | 60 / 90 |
| 60 | 12 | 20 / 28 | 28 / 40 | 40 / 56 |
| 100 | 20 | 15 / 20 | 21 / 29 | 30 / 40 |
| 200 | 25 | 10 / 14 | 15 / 20 | 21 / 28 |
| 300 | 29 | 8 / 11 | 12 / 16 | 17 / 23 |

For the real sample, the stated detectable edge uses the same formula with the edge's actual cluster-robust standard error (CR1). N3 reports power at real edges next to it.

## 7. Null simulations

The simulations live in `lib/analytics/track-record-sim.ts` and `track-record-null-*.sim.test.ts`, and each file is its own CI job. They were written and timed on development seeds 9,090,001–9,090,004 and 9,095,000–9,095,004, looking only at replay time and onset counts, never at a verdict or a rate.

**The simulated worlds.** They use the rating simulations' hourly design: shared volatility, and Kalshi tracking the benchmark at 0.1% per pp. The simulated chance is put on the E scale at 25 bp per unit, so a 2-point move is the 0.5 bp jump size. Meetings come every 30 sessions after a 62-session warm-up. Several stocks share one Kalshi path and benchmark, each with its own noise.

**Timing that set the counts** (development seeds, replay only, per stock and meeting):

| World | Time | Onsets |
| --- | --- | --- |
| No link | about 1.6 s | 0 |
| Lead plus same-hour link | about 15 s | about 5 |

The counts below keep each file near 10 minutes on an Apple-silicon Mac, which should be about 18 minutes on CI.

**The settings:**
- **N1, the whole backtest with no link.** Worlds where the stocks ignore Kalshi, at the real scale (6 stocks, 29 meetings), each replayed by the frozen signal and scored on its own stocks. 2 worlds, seeds 9,100,000–9,100,001. With so few runs, N1 mainly shows how often the signal fires without a link; the calibration evidence is N2 and N3.
- **N2-a, b, c, d, the whole backtest with signals that fire but have no edge.**
  - **Why placebo stocks:** in a single coherent stock, the frozen signal fires only when a real lead exists, and a real lead is a real edge. So zero edge needs outcomes independent of what the signal saw.
  - **Signal worlds:** 2 stocks, 8 meetings, the stocks following Kalshi by 0.3% per pp in the same hour and an hour later. There are 8 of them, seeds 9,110,000–9,110,007, two per file. Each is replayed by the frozen signal.
  - **Placebo worlds:** each signal world's onsets are scored on 125 independent placebo worlds (seeds 9,120,000 + 1,000·i + j), which have the same calendar but whose stocks ignore everything the signal saw. Beta comes from the placebo stock's own 90-day window at the decision.
  - That gives 250 null backtests per file, 1,000 in all. Each file is a setting with its own bars.
- **N3, the scoring alone.** Synthetic onsets whose outcomes don't depend on their leans. Each 1-session outcome is built from:
  - a global drift of +0.3 sd (the stocks beat the benchmark overall);
  - the meeting's own drift (sd 0.5);
  - an hour shock shared by the stocks at that hour and carried on to the meeting's next hour (AR 0.6);
  - each stock's own heavy-tailed noise.

  The 5-session outcome adds four more sessions to it. Every stock at an hour leans the same way. The five designs, 2,000 runs each (seeds 9,130,000 + 10,000·d + r, with d = 0–4 in this order):

  | Design | Shape |
  | --- | --- |
  | Minimum, balanced | 15 hours in 8 meetings (2, 2, 2, 2, 2, 2, 2, 1), 2 stocks each = 30 onsets; Buy and Sell equally likely |
  | Minimum, one meeting holding half | 8, 1, 1, 1, 1, 1, 1, 1 hours, 2 stocks each = 30 onsets |
  | Minimum, 85% Buy | As the first, with hours leaning Buy 85% of the time |
  | About 100 onsets, balanced | 50 hours in 20 meetings, 1–3 stocks each |
  | About 100 onsets, 85% Buy | As the fourth, 85% Buy |

  Leans are redrawn until each way has at least 5 onsets.
- **Reported without a bar:**
  - **Power:** outcomes shifted 0.5 and 1 sd in the lean's direction, 500 runs each, for the minimum balanced design and the 100-onset balanced design (seeds 9,180,000 + 10,000·k + r). Reported next to the mean stated detectable edge.
  - **Prefilter check:** a check that replaying every hour gives the same labels as the prefilter, on one signal-world meeting (seed 9,250,000).

**Bars,** fixed here for every setting:
- false "Some evidence" or better at most **5.2%**;
- false "Holds up so far" at most **1%**.

**Run once.** Each setting runs once, and CI's reruns use the same seeds. Rates are reported with their count, one Monte Carlo SE, and a 95% Wilson range. If a bar is missed, the miss is disclosed with its date in the results file, and nothing is re-tuned or re-run.

## 8. What is saved and shown (Stage 2, after the user approves)

**The run.**
- The real backtest runs once (`scripts/track-record-run.ts`), with logs showing counts only.
- It writes the frozen, versioned file `lib/track-record/results-v1.json`:
  - the prereg and code commits, and the run date;
  - aggregates: onsets, distinct onset hours, meetings, Buy/Sell, unscored onsets, the Hold rate and rule counts, and, at each horizon, the hit rate, chance, edge interval, p and Holm p, mean outcome in the lean's direction with its p and interval, the detectable edge, and the verdict;
  - the per-signal list: date and hour, event, ticker, lean, hit/miss at each horizon. Nothing else.
- No stock price, price series, per-signal return, or price chart goes into any committed file, results file, log, test fixture, database table, UI, or screenshot. A test pins the file's hash and checks that it holds no per-signal number.

**The panel.**
- The signal panel gets a "Track record" line: the verdict, "N signals from M separate market moves", the hit rate with its 95% range next to the random lean's (from the minimum sample up), a short plain explanation, and its scope (Fed decision events, six stocks, the dates; a one-time replay, not about the pair on screen).
- "No evidence it works" is shown plainly.
- Whatever the verdict, the badge stays capped and labeled experimental, and nothing about the signal becomes more confident: its label, level, reason, and cap are tested identical for every verdict.
