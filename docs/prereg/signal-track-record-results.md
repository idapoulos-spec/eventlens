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
   - Nothing was changed: the minimum, the cutoffs, and the method are as pre-registered. How to handle the miss is the user's decision (see below).
2. **The prefilter check didn't see a lean.**
   - On signal-world seed 9,250,000's one meeting, computing the frozen signal at every hour gave exactly the same labels as the prefiltered replay at every moment, and more than 100 moments were skipped by the prefilter.
   - But that meeting had no lean, so the test's last assertion ("some label isn't Hold") failed. The check therefore didn't show the prefilter keeping a lean.
   - Only the unit test's 5,000 hand-made cases (`track-record.test.ts`) cover that.
3. **N2 tested less than planned.** The plan aimed at 1,000 null backtests from at least 8 signal worlds. 375 runs from 3 worlds reached a p-value (above).
4. **A change from the approved plan, made before the prereg was committed.** The plan listed splits by hand (NVDA 10-for-1). The prereg instead uses the page's own `adjustIntradayForSplits`, which puts intraday bars on the daily bars' split-adjusted basis, as the page does.

## What this means for the real run

- **"Holds up so far" is well calibrated** in every setting: at most 0.7% against 1%.
- **"Some evidence" can run slightly above 5% near the minimum sample.** It was 5.5–5.7% at exactly 8 meetings and 30 onsets, and 4.5% or less by 20 meetings. A real track record near the minimum would carry that higher false rate.
- **Options for the user, none taken:**
  - (a) Keep everything, and state on the panel and in the results that "Some evidence" was measured at about 5.7% false positives at the minimum sample. Loosen only those two test bars to their measured rates with this disclosure, as was done for the 252-day coverage in v0.11.0.
  - (b) Raise the minimum sample, for example to more meetings. That changes a rule after seeing null results, so it would need new seeds, disclosed as such.
  - (c) Something else.

## The real run (Stage 2)

Not run. It waits for the user's approval.
