# Results: the experimental signal's track record

The plan behind these results is [`signal-track-record.md`](signal-track-record.md), committed as `e78f21e` before anything here ran. This file records what happened, and every deviation from that plan with its date.

## Null simulations (Stage 1): the single run, 2026-12-01

**How they ran.**
- Code at `e78f21e`, run once as `pnpm test:sim lib/analytics/track-record-null`.
- 1,616 s on an Apple-silicon Mac, two files at a time.
- CI ran the same seeds on the same commit (run 46777168540). All 102 figure lines (every rate, count, SE, range, and onset count) are identical to the local run.
- CI job times: N1 20 min, N2-a…d 9–14 min each, N3 1 min, all within the 45-minute limit.

Each rate below is given with its count, one Monte Carlo SE, and a 95% Wilson range.

### Against the bars

The bars, fixed in the prereg for every setting: false "Some evidence" or better at most **5.2%**, and false "Holds up so far" at most **1%**.

| Setting | Runs | False "Some evidence" or better | False "Holds up so far" | Result |
| --- | --- | --- | --- | --- |
| N1, no link (6 stocks × 29 meetings) | 2 | 0.0% (0 of 2), range 0–65.8% | 0.0% (0 of 2) | Within both bars (2 runs only) |
| N2-a, signals with no edge | 250 | 1.6% (4) ± 0.8, range 0.6–4.0% | 0.0% (0), range 0–1.5% | Within both |
| N2-b | 250 | 1.2% (3) ± 0.7, range 0.4–3.5% | 0.0% (0), range 0–1.5% | Within both |
| N2-c | 250 | 0.0% (0), range 0–1.5% | 0.0% (0), range 0–1.5% | Within both (none testable, below) |
| N2-d | 250 | 4.4% (11) ± 1.3, range 2.5–7.7% | 0.0% (0), range 0–1.5% | Within both |
| N3, minimum, balanced | 2,000 | **5.7% (114) ± 0.5, range 4.8–6.8%** | 0.4% (7) ± 0.1, range 0.2–0.7% | **Missed the 5.2% bar** |
| N3, minimum, one meeting holding half | 2,000 | 4.2% (83) ± 0.4, range 3.4–5.1% | 0.1% (2) ± 0.1, range 0.0–0.4% | Within both |
| N3, minimum, 85% Buy | 2,000 | **5.5% (110) ± 0.5, range 4.6–6.6%** | 0.4% (8) ± 0.1, range 0.2–0.8% | **Missed the 5.2% bar** |
| N3, about 100 onsets, balanced | 2,000 | 4.5% (90) ± 0.5, range 3.7–5.5% | 0.7% (13) ± 0.2, range 0.4–1.1% | Within both |
| N3, about 100 onsets, 85% Buy | 2,000 | 3.6% (72) ± 0.4, range 2.9–4.5% | 0.3% (5) ± 0.1, range 0.1–0.6% | Within both |

**"Holds up so far" stayed within its 1% bar in every setting** (at most 0.7%). **"Some evidence" missed its 5.2% bar in two of the five N3 designs, both at exactly the minimum sample.**

### N1: the whole backtest with no link

Both worlds (seeds 9,100,000 and 9,100,001) produced **0 onsets**. Each had 36,540 moments, of which the frozen signal was computed at 2,562 and 2,694. The rest held by the prefilter. Both verdicts were "Not enough history yet".

### N2: signals that fire with no edge

The eight signal worlds produced these onsets before placebo scoring:

| Seed | 9,110,000 | 9,110,001 | 9,110,002 | 9,110,003 | 9,110,004 | 9,110,005 | 9,110,006 | 9,110,007 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Onsets | 67 | 19 | 64 | 45 | 31 | 33 | 65 | 37 |

**Only 3 of the 8 signal worlds reached a p-value.** In N2-a, b, and d, exactly 125 of the 250 runs were "Not enough history yet": all of one signal world's placebos. In N2-c it was all 250. A world with 8 meetings needs onsets in every meeting and at least 5 each way, and 5 of the 8 signal worlds didn't have that. So the bars above count 1,000 runs, but only **375 runs from 3 signal worlds** tested anything. Among those 375:

| | False "Some evidence" or better | False "Holds up so far" |
| --- | --- | --- |
| N2-a's tested world | 3.2% (4 of 125) ± 1.6, range 1.3–7.9% | 0 |
| N2-b's tested world | 2.4% (3 of 125) ± 1.4, range 0.8–6.8% | 0 |
| N2-d's tested world | **8.8% (11 of 125) ± 2.5, range 5.0–15.1%** | 0 |
| **Pooled** | **4.8% (18 of 375) ± 1.1, range 3.1–7.5%** | 0.0% (0 of 375), range 0–1.0% |

The pooled rate is within the bar. The rate conditional on one signal pattern (N2-d's) was above it. These per-world rates are computed from the file totals: no placebo of an untestable world can reach a verdict other than "Not enough history yet", because its onsets come from the signal world.

### N3: power with a real edge (reported, no bar)

Outcomes were shifted in the lean's direction, 500 runs each. The test output labels these lines "false …", but for these runs they are power.

| Design | Shift | Mean 1-session edge | Stated detectable edge (mean) | "Some evidence" or better | "Holds up so far" |
| --- | --- | --- | --- | --- | --- |
| Minimum, balanced | 0.5 sd | 13.9 points | 31.0 points | 44.8% (224) ± 2.2, range 40.5–49.2% | 11.0% (55) ± 1.4, range 8.5–14.0% |
| Minimum, balanced | 1 sd | 26.6 points | 27.5 points | 89.4% (447) ± 1.4, range 86.4–91.8% | 51.0% (255) ± 2.2, range 46.6–55.4% |
| About 100 onsets, balanced | 0.5 sd | 14.6 points | 17.9 points | 87.4% (437) ± 1.5, range 84.2–90.0% | 57.2% (286) ± 2.2, range 52.8–61.5% |
| About 100 onsets, balanced | 1 sd | 27.6 points | 15.8 points | 100.0% (500), range 99.2–100% | 99.0% (495) ± 0.4, range 97.7–99.6% |

Where the true edge is about the stated detectable edge (the minimum design at 1 sd: 26.6 against 27.5 points), "Some evidence" came up in 89.4%. So the stated detectable edge holds its 80% claim and is a little cautious.

## Deviations and disclosures

Each of these is dated 2026-12-01. None was re-run or re-tuned.

1. **Two N3 designs missed the "Some evidence" bar.**
   - The rates were 5.7% (minimum, balanced) and 5.5% (minimum, 85% Buy) against 5.2%. Both are at exactly the minimum sample: 30 onsets, 15 hours, 8 meetings.
   - At about 100 onsets in 20 meetings, the same designs gave 4.5% and 3.6%.
   - This is consistent with the meeting-clustered bootstrap being slightly liberal with 8 clusters. Per-horizon rates weren't recorded.
   - The two bar tests in `track-record-null-synthetic.sim.test.ts` fail, so CI's Simulations job is red on this branch.
   - Nothing was changed: the minimum, the cutoffs, and the method are as pre-registered. The user decided how to handle the miss on 2026-12-01 (see below).
2. **The prefilter check didn't see a lean.**
   - On signal-world seed 9,250,000's one meeting, computing the frozen signal at every hour gave exactly the same labels as the prefiltered replay at every moment, and more than 100 moments were skipped by the prefilter.
   - But that meeting had no lean, so the test's last assertion ("some label isn't Hold") failed. The check therefore didn't show the prefilter keeping a lean.
   - Only the unit test's 5,000 hand-made cases (`track-record.test.ts`) covered that. Fixed on 2026-12-01 with a seed that leans (below).
3. **N2 tested less than planned.** The plan aimed at 1,000 null backtests from at least 8 signal worlds. 375 runs from 3 worlds reached a p-value (above).
4. **A change from the approved plan, made before the prereg was committed.** The plan listed splits by hand (NVDA 10-for-1). The prereg instead uses the page's own `adjustIntradayForSplits`, which puts intraday bars on the daily bars' split-adjusted basis, as the page does.

## What this means for the real run

- **"Holds up so far" is well calibrated** in every setting: at most 0.7% against 1%.
- **"Some evidence" can run slightly above 5% near the minimum sample.** It was 5.5–5.7% at exactly 8 meetings and 30 onsets, and 4.5% or less by 20 meetings. A real track record near the minimum would carry that higher false rate.
- **The user chose option (a) on 2026-12-01:** keep the method and disclose (next section).

## Decision and follow-ups, 2026-12-01

Nothing below re-ran a null simulation, changed a rule, or touched the pre-registration.

1. **The method is kept, and the miss is disclosed.** Measured at exactly the minimum sample (30 onsets, 15 onset hours, 8 meetings), "Some evidence" came up falsely in:
   - **5.7% (114 of 2,000) ± 0.5, 95% range 4.8–6.8%** with balanced leans;
   - **5.5% (110 of 2,000) ± 0.5, range 4.6–6.6%** with 85% Buy.

   The prereg's bar was 5.2%. Only those two test bars are loosened, to the measured rates (114/2,000 and 110/2,000), with this disclosure in `track-record-null-synthetic.sim.test.ts`'s comments. Every other bar is unchanged, including every "Holds up so far" bar.
2. **N2's coverage fell short.** Only **375 of the 1,000 runs** (3 of the 8 signal worlds) met the minimum sample and could reach a p-value; the other 625 were "Not enough history yet". Among the informative runs:
   - **Pooled:** a false "Some evidence" rate of **4.8% (18 of 375) ± 1.1, range 3.1–7.5%**.
   - **N2-d's informative world:** **8.8% (11 of 125) ± 2.5, range 5.0–15.1%**.
   - **"Holds up so far":** 0 of 375 (range 0–1.0%).
3. **The every-hour check now covers a lean.** This fixes test coverage; it isn't a rule change. Seed 9,260,000 is the first fresh seed from 9,260,000 whose single signal-world meeting leans; it was found from the prefiltered replay's labels alone. Computing the frozen signal at every hour gave the same label as the prefiltered replay at all 210 moments. The prefilter skipped 198 of them, and all 5 lean hours (all Buy) matched. Only this test was run; the null simulations weren't.
4. **The Stage 2 panel wording is decided.** When the verdict is "Some evidence", the track-record line adds a short sentence: at small samples, this label can appear about 6% of the time even when the signal has no real edge. The 6% rounds the measured 5.7%.

## The real run (Stage 2)

The user approved Stage 2 on 2026-12-01.

### Aborted attempts (none is the run)

Each attempt stopped before any statistic, as the prereg requires.

1. **Attempt 1:** Twelve Data answered 429 (rate limit) on the 21st request at 8.5 s spacing. The run now waits 12 s between requests (`0b02c21`), which changes fetch timing only.
2. **Attempt 2:** all 28 requests succeeded, but the prereg's completeness check flagged four SPY sessions. A diagnostic fetch (4 credits, bar times only) showed these are features of Twelve Data's data, so another retry couldn't pass. Times are New York:

   | Date | SPY's half-hour bars at Twelve Data |
   | --- | --- |
   | 2023-03-22 (full session, an FOMC decision day) | 12 of 13; the bar closing at 11:00 is missing |
   | 2024-07-03 (1 PM early close) | 10:00–13:00 complete, plus a 13:30 print |
   | 2024-11-29 (1 PM early close) | 10:00–13:00 complete, plus 13:30 and 16:00 prints |
   | 2024-12-24 (1 PM early close) | 10:00–13:00 complete, plus 13:30 and 16:00 prints |

### Data deviation, decided 2026-12-01 before any statistic was computed

At the user's decision, the completeness check (prereg §2) and the outcome bars change as follows. Nothing else changes: not the signal, the replay, the minimum sample, the statistics, or the verdicts.

1. **Early closes.** A session on NYSE's 1:00 PM early-close calendar for the span counts as complete when every half hour from 10:00 to 13:00 is there: 2023-07-03, 2023-11-24, 2024-07-03, 2024-11-29, 2024-12-24, 2025-07-03, 2025-11-28, 2025-12-24.
   - **Signal's inputs:** bars after 13:00 on those days are kept exactly as the page shows them, so the replay still matches the page.
   - **Outcomes:** only bars inside the official session count as entry or exit prices, so nothing after 13:00 on an early close.
   - **Calendar check (removed, see the note of 2026-12-01 below):** as first written, if SPY had any bar closing from 14:00 to 15:30 on a listed day, the run stopped.
2. **Gaps Twelve Data itself lacks.** A missing half-hour close on a session passes only if a second fetch of that symbol lacks the same close. Any difference between the two fetches stops the run. Every confirmed gap is listed in `lib/track-record/results-v1.json`.
3. **A count before any outcome.** After the replay, and before any outcome is computed, the run counts the scored onsets with an entry or exit on the four flagged sessions, from times alone. It records that count, then computes outcomes once. 2023-03-22 was an FOMC decision day.

The checks are in `lib/track-record/checks.ts`, with tests. Neither the prereg's other rules nor the prereg file change.

**Note, 2026-12-01, still before any statistic.** Attempt 3 stopped on the calendar check above.
- **Why:** on 2023-07-03, a certain NYSE 1 PM early close, Twelve Data has every SPY half-hour bar from 10:00 to 16:00 (13 bars, confirmed with a 1-credit request of bar times only). They are prints after the close.
- **Who added it:** the calendar check was this implementation's own safeguard, not part of the user's decision. It assumed an early close would have no afternoon bars, and Twelve Data's data contradicts that.
- **What changed:** the check is removed. The user's rule handles that day as intended: complete at 10:00–13:00, later prints kept for the signal's inputs as the page shows them, and nothing after 13:00 in entry or exit prices.
- **Aborts so far:** 3 (a rate limit, the flagged sessions, this check), each for a different cause.

### The run (attempt 4), 2026-12-01: "Not enough history yet"

This is the one run, frozen in `lib/track-record/results-v1.json`.
- **Code:** `19bbb2f`, under the pre-registration at `e78f21e`. It finished 2026-12-02 02:32 UTC.
- **Requests:** 48 to Twelve Data: 28 for the first fetch and 20 for the second fetch of the five symbols with gaps.

**Confirmed gaps.** Both fetches lacked the same six closes, all on 2023-03-22 (an FOMC decision day): 11:00 for SPY, QQQ, TLT, JPM, and NVDA, and 16:00 for JPM. KRE and XLF had none.

**Onsets on the flagged sessions,** counted before any outcome: **0**.

**What the frozen signal did.** Across 6 stocks and 29 meeting periods there were 36,635 moments. The signal was computed at 5,706 of them; at the other 30,929, Kalshi's recent moves couldn't reach the jump size, so the prefilter held them. Among the computed moments:

| Rule | Moments |
| --- | --- |
| S2, too little data to test | 1,050 |
| S3, Kalshi doesn't move first | 4,526 |
| S4, both ways | 17 |
| S6, the lead is weak (fragile or no range) | 88 |
| S7, the card's badge is below Moderate | 25 |
| S8, S9, S10 | 0 |

A Kalshi-first lead passed its corrected test in 113 moments (S6 + S7), plus 17 more where a stock-first lag passed too. Every one was fragile or capped by the card's badge, so the signal never leaned.

**Result.** **0 lean hours, so 0 onsets: no signals from no separate market moves.** The Hold rate was 100% (36,635 of 36,635). The verdict is **"Not enough history yet"**: short on every part of the minimum sample (30 onsets, 15 onset hours, 8 meetings, 5 each way). No p-value, interval, or detectable edge is computed below the minimum.

This is the outcome the prereg expected. On these Fed decision events and stocks, the frozen v0.17.0 signal, run as the page runs it, didn't lean even once. So there is no track record yet to judge whether its leans would be right.
