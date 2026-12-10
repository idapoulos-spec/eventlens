# Results: CPI and jobs surprises and the overnight move in stocks

The plan behind these results is [`surprise-study.md`](surprise-study.md), committed as `c9b9306` before anything here ran. This file records what happened, and every deviation from that plan with its date.

## Null simulations (Stage 1): the run of record, 2026-12-10

**How they ran.**
- **The run of record:** CI run 48661392285 on `c9b9306`, the prereg commit (its head commit checked). It was started by pushing the simulations' commit (`4e77e41`) and the prereg together, so it is these files' first run anywhere.
- **No local run of the null simulations,** at the user's decision. Locally there were only timing runs on development seeds, which printed time and nothing else.
- **Job times,** both well within the 45-minute limit:
  - "Simulation (surprise-null)", with N1, N2 and power: 5 min 52 s. The tests took 333 s: N1 161 s, N2 108 s, power 19, 21 and 23 s.
  - "Simulation (surprise-null-market)", with N3: 12 min 29 s. The test took 730 s.
- **"Simulations" passed,** and so did every other job in the run.

Each rate below is given with its count of 20,000 runs (2,000 for power), one Monte Carlo SE, and a 95% Wilson range. Every figure line from the two jobs' logs is copied at the end of this file, since CI's logs expire.

### Against the bars

The bars, fixed in the prereg (section 7), for false "Some evidence" or better:
- at most **2.9%** for each null directional test;
- at most **5.5%** for `payrolls:SPY` (two-sided).

Any false "Clear link" among a setting's null tests: at most **5.5%**.

| Test | Bar | N1, the real design | N2, the minimum sample (25 per series) |
| --- | --- | --- | --- |
| `cpi:TLT` | 2.9% | 2.74% (548) ± 0.12, range 2.52–2.98% | 2.65% (529) ± 0.11, range 2.43–2.88% |
| `cpi:QQQ` | 2.9% | 2.70% (539) ± 0.11, range 2.48–2.93% | 2.83% (566) ± 0.12, range 2.61–3.07% |
| `cpi:SPY` | 2.9% | 2.84% (568) ± 0.12, range 2.62–3.08% | 2.75% (550) ± 0.12, range 2.53–2.99% |
| `cpi:QQQ-adjusted` | 2.9% | 2.72% (544) ± 0.12, range 2.50–2.95% | 2.79% (557) ± 0.12, range 2.57–3.02% |
| `payrolls:TLT` | 2.9% | 2.54% (509) ± 0.11, range 2.34–2.77% | 2.61% (523) ± 0.11, range 2.40–2.85% |
| `payrolls:KRE` | 2.9% | 2.79% (558) ± 0.12, range 2.57–3.03% | 2.50% (501) ± 0.11, range 2.30–2.73% |
| `payrolls:SPY` (two-sided) | 5.5% | 5.38% (1,077) ± 0.16, range 5.08–5.71% | 5.06% (1,012) ± 0.15, range 4.76–5.37% |
| `payrolls:KRE-adjusted` | 2.9% | 2.60% (521) ± 0.11, range 2.39–2.84% | 2.61% (522) ± 0.11, range 2.40–2.84% |
| Any false "Clear link" among all 8 | 5.5% | 2.94% (588) ± 0.12, range 2.71–3.18% | 2.27% (454) ± 0.11, range 2.07–2.49% |

| N3: the market moves, the sectors only follow it | Bar | Rate |
| --- | --- | --- |
| `cpi:QQQ-adjusted` | 2.9% | 2.37% (473) ± 0.11, range 2.16–2.58% |
| `payrolls:KRE-adjusted` | 2.9% | 2.56% (512) ± 0.11, range 2.35–2.79% |
| Any false "Clear link" among the two | 5.5% | 0.90% (180) ± 0.07, range 0.78–1.04% |

**All 21 bars were met.** No run of N1, N2 or N3 fell below the minimum sample.

**The closest margins were in N1:**
- `cpi:SPY` was 12 runs under its bar (568 against 580).
- `payrolls:SPY` was 23 runs under its bar (1,077 against 1,100).

### What the null runs show beyond the bars (reported, no bar)

**The test is slightly liberal on the real design.**
- **Two-sided rejections:** in N1, every test's rate at p < 0.05 was above 5%, from 5.22% to 5.65%, averaging 5.41% over the 8 tests. For 5 of the 8, the 95% range leaves out 5%.
- **Directional "Some evidence" or better:** 2.54–2.84% across the 7 directional tests, averaging 2.70%, against a nominal 2.5%.
- **N2 was closer to nominal:** two-sided 5.06–5.44%, averaging 5.22%; directional 2.50–2.83%, averaging 2.68%.
- **What it means for Stage 2:** a "Some evidence" there carries a false rate nearer 2.7% than 2.5%. That's within the bar fixed for it, and nothing was changed.

**With no link anywhere, "Some evidence" shows up somewhere about one time in five.**
- **How often:** at least one of the 8 null tests reached "Some evidence" or better in 19.39% of N1's runs (3,879) ± 0.28, range 18.85–19.95%, and in 19.32% of N2's (3,865) ± 0.28, range 18.78–19.88%.
- **Why it matters:** this is why "Some evidence" says it isn't corrected for testing 8 pairings. Where results appear is decided at the Stage 2 review, and that choice should allow for this rate.

**"Clear link" was rare.**
- **Per test,** a false "Clear link" happened 0.30–0.40% of the time for each directional test in N1, and 0.73% for `payrolls:SPY`.
- **Family-wise,** it was 2.94% in N1 and 2.27% in N2. That's well under Holm's 5%, because 7 of the 8 tests also need the predicted sign.

**A slope against the prediction** (p < 0.05 the other way) happened 2.50–2.96% of the time per directional test in N1 and 2.44–2.65% in N2. So "It moved the opposite way from the hypothesis" also appears by chance about as often as "Some evidence".

**Mean slopes were near 0 in N1:** at most 0.003 in size, per 0.1 point of CPI or per 100 thousand jobs.

### N3: the market moves with the surprise, and the sectors only through β

- **β̂ didn't produce false adjusted findings.** In N3, SPY and TLT moved with the surprise (correlation about 0.4), and β̂ came from the 250 sessions before each event. Both adjusted tests stayed within their bars (above).
- **The six raw tests had links in N3** (reported, no bar). "Against the prediction" happened in 0–3 runs of 20,000 for each of them.

| Test | "Some evidence" or better | "Clear link" |
| --- | --- | --- |
| `cpi:TLT` | 53.39% (10,678) ± 0.35, range 52.70–54.08% | 27.05% (5,410) ± 0.31, range 26.44–27.67% |
| `cpi:QQQ` | 41.91% (8,381) ± 0.35, range 41.22–42.59% | 18.91% (3,782) ± 0.28, range 18.37–19.46% |
| `cpi:SPY` | 54.37% (10,875) ± 0.35, range 53.68–55.06% | 28.52% (5,704) ± 0.32, range 27.90–29.15% |
| `payrolls:TLT` | 58.65% (11,730) ± 0.35, range 57.97–59.33% | 31.96% (6,392) ± 0.33, range 31.32–32.61% |
| `payrolls:KRE` | 30.91% (6,182) ± 0.33, range 30.27–31.55% | 12.11% (2,421) ± 0.23, range 11.66–12.56% |
| `payrolls:SPY` | 60.59% (12,118) ± 0.35, range 59.91–61.27% | 34.13% (6,827) ± 0.34, range 33.48–34.80% |

### Power: CPI and TLT with a true link (reported, no bar)

The real design, with the other 7 tests null, 2,000 runs at each correlation. Slopes are in the simulated worlds' units: percentage points of overnight return per 0.1 point of CPI surprise.

| Correlation (about) | "Some evidence" or better | "Clear link" | Mean slope | Mean stated detectable slope |
| --- | --- | --- | --- | --- |
| 0.3 | 33.00% (660) ± 1.05, range 30.97–35.09% | 10.30% (206) ± 0.68, range 9.04–11.71% | −0.157 | 0.284 |
| 0.4 | 51.75% (1,035) ± 1.12, range 49.56–53.93% | 25.40% (508) ± 0.97, range 23.54–27.35% | −0.216 | 0.285 |
| 0.5 | 73.65% (1,473) ± 0.99, range 71.68–75.53% | 45.20% (904) ± 1.11, range 43.03–47.39% | −0.291 | 0.287 |

**The prereg's expectations were optimistic for worlds like these.**
- **What it expected.** Its "What to expect" put the detectable correlation at about 0.4 for "Some evidence" and about 0.5 for "Clear link". Those figures come from the inflation-1 column of its table, which gives 80% power at 0.41 and 0.51 with 42 events.
- **What the simulations show.**
  - **"Some evidence":** 52% power at a correlation of about 0.4, and 74% at about 0.5. Those fit the table's inflation-1.5 column (80% at 0.49).
  - **"Clear link":** 45% power at about 0.5. The table's inflation-1.5 column gives 80% at 0.59.
- **The stated detectable slope also runs a little optimistic.** At about 0.5, the mean slope was about the size of the mean stated detectable slope (0.291 against 0.287), and power was 74%, not 80%.
- **The correlations are approximate,** as the prereg says (section 7). Each link is set against an average release morning's noise.

**The 7 null tests in the power runs** (no bar):
- Directional false "Some evidence" or better: 1.95–3.00%.
- `payrolls:SPY`: 4.90–5.05%.
- Any false "Clear link": 2.20–2.75%.

## Deviations

- **From the prereg, Stage 1: none.**
- **From the plan approved before the prereg** (these are fixed in the prereg itself):
  - **Seeds renumbered.** The plan sketched N2 at 9,310,000 and up, inside N1's 20,000 seeds, so the prereg moved N2, N3 and power to their own ranges.
  - **Two simulation files and two CI jobs, not one.** Together they would have run longer than the plan allowed one file.
- **Timing.** The prereg's timing was measured locally while another session loaded the same Mac. CI's job times are the ones above.

## Stage 2

Not started: it waits for the user's review of these results.

## The figure lines, as CI printed them

From the logs of run 48661392285, jobs "Simulation (surprise-null)" and "Simulation (surprise-null-market)". Only terminal color codes were removed. In each line, "mean slope" and "mean detectable" are per 0.1 point of CPI or per 100 thousand jobs, in the simulated worlds' units. N2's surprises are drawn on a unit scale, so its slopes and detectable slopes aren't comparable with N1's.

```text
N1, the real design (42 CPI, 37 jobs events), no link: 20000 runs, 161 s
  cpi:TLT (null): "Some evidence" or better 2.74% (548 of 20000) ± 0.12, range 2.52–2.98%; "Clear link" 0.34% (69 of 20000) ± 0.04, range 0.27–0.44%; against the prediction 2.77% (553 of 20000) ± 0.12, range 2.55–3.00%; two-sided p < 0.05 5.50% (1101 of 20000) ± 0.16, range 5.20–5.83%; not enough events 0; mean slope 0.0002, mean detectable 0.2841
  cpi:QQQ (null): "Some evidence" or better 2.70% (539 of 20000) ± 0.11, range 2.48–2.93%; "Clear link" 0.32% (63 of 20000) ± 0.04, range 0.25–0.40%; against the prediction 2.96% (591 of 20000) ± 0.12, range 2.73–3.20%; two-sided p < 0.05 5.65% (1130 of 20000) ± 0.16, range 5.34–5.98%; not enough events 0; mean slope -0.0014, mean detectable 0.4487
  cpi:SPY (null): "Some evidence" or better 2.84% (568 of 20000) ± 0.12, range 2.62–3.08%; "Clear link" 0.36% (71 of 20000) ± 0.04, range 0.28–0.45%; against the prediction 2.74% (548 of 20000) ± 0.12, range 2.52–2.98%; two-sided p < 0.05 5.58% (1116 of 20000) ± 0.16, range 5.27–5.91%; not enough events 0; mean slope -0.0009, mean detectable 0.3291
  cpi:QQQ-adjusted (null): "Some evidence" or better 2.72% (544 of 20000) ± 0.12, range 2.50–2.95%; "Clear link" 0.34% (68 of 20000) ± 0.04, range 0.27–0.43%; against the prediction 2.50% (500 of 20000) ± 0.11, range 2.29–2.73%; two-sided p < 0.05 5.22% (1044 of 20000) ± 0.16, range 4.92–5.54%; not enough events 0; mean slope -0.0004, mean detectable 0.2319
  payrolls:TLT (null): "Some evidence" or better 2.54% (509 of 20000) ± 0.11, range 2.34–2.77%; "Clear link" 0.30% (60 of 20000) ± 0.04, range 0.23–0.39%; against the prediction 2.71% (543 of 20000) ± 0.11, range 2.50–2.95%; two-sided p < 0.05 5.26% (1052 of 20000) ± 0.16, range 4.96–5.58%; not enough events 0; mean slope 0.0009, mean detectable 0.4226
  payrolls:KRE (null): "Some evidence" or better 2.79% (558 of 20000) ± 0.12, range 2.57–3.03%; "Clear link" 0.40% (81 of 20000) ± 0.04, range 0.33–0.50%; against the prediction 2.64% (528 of 20000) ± 0.11, range 2.43–2.87%; two-sided p < 0.05 5.43% (1086 of 20000) ± 0.16, range 5.12–5.75%; not enough events 0; mean slope 0.0028, mean detectable 0.9140
  payrolls:SPY (null): "Some evidence" or better 5.38% (1077 of 20000) ± 0.16, range 5.08–5.71%; "Clear link" 0.73% (147 of 20000) ± 0.06, range 0.63–0.86%; against the prediction 0.00% (0 of 20000) ± 0.00, range 0.00–0.02%; two-sided p < 0.05 5.38% (1077 of 20000) ± 0.16, range 5.08–5.71%; not enough events 0; mean slope 0.0006, mean detectable 0.4899
  payrolls:KRE-adjusted (null): "Some evidence" or better 2.60% (521 of 20000) ± 0.11, range 2.39–2.84%; "Clear link" 0.40% (79 of 20000) ± 0.04, range 0.32–0.49%; against the prediction 2.67% (533 of 20000) ± 0.11, range 2.45–2.90%; two-sided p < 0.05 5.27% (1054 of 20000) ± 0.16, range 4.97–5.59%; not enough events 0; mean slope 0.0021, mean detectable 0.6878
  any false "Clear link" among the null tests (cpi:TLT, cpi:QQQ, cpi:SPY, cpi:QQQ-adjusted, payrolls:TLT, payrolls:KRE, payrolls:SPY, payrolls:KRE-adjusted): 2.94% (588 of 20000) ± 0.12, range 2.71–3.18%
  any false "Some evidence" or better among them (reported, no bar): 19.39% (3879 of 20000) ± 0.28, range 18.85–19.95%
N2, the minimum sample (25 events per series), no link: 20000 runs, 108 s
  cpi:TLT (null): "Some evidence" or better 2.65% (529 of 20000) ± 0.11, range 2.43–2.88%; "Clear link" 0.26% (51 of 20000) ± 0.04, range 0.19–0.34%; against the prediction 2.58% (516 of 20000) ± 0.11, range 2.37–2.81%; two-sided p < 0.05 5.22% (1045 of 20000) ± 0.16, range 4.93–5.54%; not enough events 0; mean slope 0.0025, mean detectable 3.3143
  cpi:QQQ (null): "Some evidence" or better 2.83% (566 of 20000) ± 0.12, range 2.61–3.07%; "Clear link" 0.30% (60 of 20000) ± 0.04, range 0.23–0.39%; against the prediction 2.53% (506 of 20000) ± 0.11, range 2.32–2.76%; two-sided p < 0.05 5.36% (1072 of 20000) ± 0.16, range 5.06–5.68%; not enough events 0; mean slope -0.0451, mean detectable 5.2196
  cpi:SPY (null): "Some evidence" or better 2.75% (550 of 20000) ± 0.12, range 2.53–2.99%; "Clear link" 0.33% (66 of 20000) ± 0.04, range 0.26–0.42%; against the prediction 2.44% (487 of 20000) ± 0.11, range 2.23–2.66%; two-sided p < 0.05 5.18% (1037 of 20000) ± 0.16, range 4.89–5.50%; not enough events 0; mean slope -0.0294, mean detectable 3.8118
  cpi:QQQ-adjusted (null): "Some evidence" or better 2.79% (557 of 20000) ± 0.12, range 2.57–3.02%; "Clear link" 0.27% (55 of 20000) ± 0.04, range 0.21–0.36%; against the prediction 2.65% (530 of 20000) ± 0.11, range 2.44–2.88%; two-sided p < 0.05 5.44% (1087 of 20000) ± 0.16, range 5.13–5.76%; not enough events 0; mean slope -0.0101, mean detectable 2.6898
  payrolls:TLT (null): "Some evidence" or better 2.61% (523 of 20000) ± 0.11, range 2.40–2.85%; "Clear link" 0.26% (52 of 20000) ± 0.04, range 0.20–0.34%; against the prediction 2.56% (513 of 20000) ± 0.11, range 2.35–2.79%; two-sided p < 0.05 5.18% (1036 of 20000) ± 0.16, range 4.88–5.50%; not enough events 0; mean slope 0.1244, mean detectable 33.0743
  payrolls:KRE (null): "Some evidence" or better 2.50% (501 of 20000) ± 0.11, range 2.30–2.73%; "Clear link" 0.25% (50 of 20000) ± 0.04, range 0.19–0.33%; against the prediction 2.62% (524 of 20000) ± 0.11, range 2.41–2.85%; two-sided p < 0.05 5.13% (1025 of 20000) ± 0.16, range 4.83–5.44%; not enough events 0; mean slope -0.0252, mean detectable 71.4770
  payrolls:SPY (null): "Some evidence" or better 5.06% (1012 of 20000) ± 0.15, range 4.76–5.37%; "Clear link" 0.53% (105 of 20000) ± 0.05, range 0.43–0.64%; against the prediction 0.00% (0 of 20000) ± 0.00, range 0.00–0.02%; two-sided p < 0.05 5.06% (1012 of 20000) ± 0.15, range 4.76–5.37%; not enough events 0; mean slope 0.0618, mean detectable 38.2382
  payrolls:KRE-adjusted (null): "Some evidence" or better 2.61% (522 of 20000) ± 0.11, range 2.40–2.84%; "Clear link" 0.26% (52 of 20000) ± 0.04, range 0.20–0.34%; against the prediction 2.54% (508 of 20000) ± 0.11, range 2.33–2.77%; two-sided p < 0.05 5.15% (1030 of 20000) ± 0.16, range 4.85–5.47%; not enough events 0; mean slope -0.1034, mean detectable 53.2637
  any false "Clear link" among the null tests (cpi:TLT, cpi:QQQ, cpi:SPY, cpi:QQQ-adjusted, payrolls:TLT, payrolls:KRE, payrolls:SPY, payrolls:KRE-adjusted): 2.27% (454 of 20000) ± 0.11, range 2.07–2.49%
  any false "Some evidence" or better among them (reported, no bar): 19.32% (3865 of 20000) ± 0.28, range 18.78–19.88%
Power, CPI and TLT at a correlation of about −0.3: 2000 runs, 19 s
  cpi:TLT (with a link): "Some evidence" or better 33.00% (660 of 2000) ± 1.05, range 30.97–35.09%; "Clear link" 10.30% (206 of 2000) ± 0.68, range 9.04–11.71%; against the prediction 0.00% (0 of 2000) ± 0.00, range 0.00–0.19%; two-sided p < 0.05 33.00% (660 of 2000) ± 1.05, range 30.97–35.09%; not enough events 0; mean slope -0.1568, mean detectable 0.2842
  cpi:QQQ (null): "Some evidence" or better 2.40% (48 of 2000) ± 0.34, range 1.81–3.17%; "Clear link" 0.50% (10 of 2000) ± 0.16, range 0.27–0.92%; against the prediction 2.45% (49 of 2000) ± 0.35, range 1.86–3.22%; two-sided p < 0.05 4.85% (97 of 2000) ± 0.48, range 3.99–5.88%; not enough events 0; mean slope 0.0029, mean detectable 0.4446
  cpi:SPY (null): "Some evidence" or better 2.50% (50 of 2000) ± 0.35, range 1.90–3.28%; "Clear link" 0.55% (11 of 2000) ± 0.17, range 0.31–0.98%; against the prediction 2.60% (52 of 2000) ± 0.36, range 1.99–3.39%; two-sided p < 0.05 5.10% (102 of 2000) ± 0.49, range 4.22–6.15%; not enough events 0; mean slope -0.0009, mean detectable 0.3261
  cpi:QQQ-adjusted (null): "Some evidence" or better 2.45% (49 of 2000) ± 0.35, range 1.86–3.22%; "Clear link" 0.15% (3 of 2000) ± 0.09, range 0.05–0.44%; against the prediction 3.10% (62 of 2000) ± 0.39, range 2.43–3.95%; two-sided p < 0.05 5.55% (111 of 2000) ± 0.51, range 4.63–6.64%; not enough events 0; mean slope 0.0036, mean detectable 0.2296
  payrolls:TLT (null): "Some evidence" or better 1.95% (39 of 2000) ± 0.31, range 1.43–2.65%; "Clear link" 0.30% (6 of 2000) ± 0.12, range 0.14–0.65%; against the prediction 2.35% (47 of 2000) ± 0.34, range 1.77–3.11%; two-sided p < 0.05 4.30% (86 of 2000) ± 0.45, range 3.50–5.28%; not enough events 0; mean slope -0.0021, mean detectable 0.4202
  payrolls:KRE (null): "Some evidence" or better 2.10% (42 of 2000) ± 0.32, range 1.56–2.83%; "Clear link" 0.25% (5 of 2000) ± 0.11, range 0.11–0.58%; against the prediction 2.50% (50 of 2000) ± 0.35, range 1.90–3.28%; two-sided p < 0.05 4.60% (92 of 2000) ± 0.47, range 3.77–5.61%; not enough events 0; mean slope -0.0007, mean detectable 0.9142
  payrolls:SPY (null): "Some evidence" or better 4.95% (99 of 2000) ± 0.49, range 4.08–5.99%; "Clear link" 0.70% (14 of 2000) ± 0.19, range 0.42–1.17%; against the prediction 0.00% (0 of 2000) ± 0.00, range 0.00–0.19%; two-sided p < 0.05 4.95% (99 of 2000) ± 0.49, range 4.08–5.99%; not enough events 0; mean slope -0.0039, mean detectable 0.4896
  payrolls:KRE-adjusted (null): "Some evidence" or better 2.30% (46 of 2000) ± 0.34, range 1.73–3.05%; "Clear link" 0.10% (2 of 2000) ± 0.07, range 0.03–0.36%; against the prediction 2.50% (50 of 2000) ± 0.35, range 1.90–3.28%; two-sided p < 0.05 4.80% (96 of 2000) ± 0.48, range 3.95–5.83%; not enough events 0; mean slope 0.0038, mean detectable 0.6834
  any false "Clear link" among the null tests (cpi:QQQ, cpi:SPY, cpi:QQQ-adjusted, payrolls:TLT, payrolls:KRE, payrolls:SPY, payrolls:KRE-adjusted): 2.20% (44 of 2000) ± 0.33, range 1.64–2.94%
  any false "Some evidence" or better among them (reported, no bar): 15.00% (300 of 2000) ± 0.80, range 13.50–16.63%
Power, CPI and TLT at a correlation of about −0.4: 2000 runs, 21 s
  cpi:TLT (with a link): "Some evidence" or better 51.75% (1035 of 2000) ± 1.12, range 49.56–53.93%; "Clear link" 25.40% (508 of 2000) ± 0.97, range 23.54–27.35%; against the prediction 0.00% (0 of 2000) ± 0.00, range 0.00–0.19%; two-sided p < 0.05 51.75% (1035 of 2000) ± 1.12, range 49.56–53.93%; not enough events 0; mean slope -0.2160, mean detectable 0.2845
  cpi:QQQ (null): "Some evidence" or better 2.85% (57 of 2000) ± 0.37, range 2.21–3.67%; "Clear link" 0.30% (6 of 2000) ± 0.12, range 0.14–0.65%; against the prediction 2.70% (54 of 2000) ± 0.36, range 2.08–3.51%; two-sided p < 0.05 5.55% (111 of 2000) ± 0.51, range 4.63–6.64%; not enough events 0; mean slope 0.0051, mean detectable 0.4448
  cpi:SPY (null): "Some evidence" or better 2.70% (54 of 2000) ± 0.36, range 2.08–3.51%; "Clear link" 0.45% (9 of 2000) ± 0.15, range 0.24–0.85%; against the prediction 2.10% (42 of 2000) ± 0.32, range 1.56–2.83%; two-sided p < 0.05 4.80% (96 of 2000) ± 0.48, range 3.95–5.83%; not enough events 0; mean slope 0.0050, mean detectable 0.3250
  cpi:QQQ-adjusted (null): "Some evidence" or better 2.45% (49 of 2000) ± 0.35, range 1.86–3.22%; "Clear link" 0.40% (8 of 2000) ± 0.14, range 0.20–0.79%; against the prediction 3.00% (60 of 2000) ± 0.38, range 2.34–3.84%; two-sided p < 0.05 5.45% (109 of 2000) ± 0.51, range 4.54–6.53%; not enough events 0; mean slope -0.0007, mean detectable 0.2336
  payrolls:TLT (null): "Some evidence" or better 2.40% (48 of 2000) ± 0.34, range 1.81–3.17%; "Clear link" 0.15% (3 of 2000) ± 0.09, range 0.05–0.44%; against the prediction 2.55% (51 of 2000) ± 0.35, range 1.94–3.34%; two-sided p < 0.05 4.95% (99 of 2000) ± 0.49, range 4.08–5.99%; not enough events 0; mean slope 0.0020, mean detectable 0.4220
  payrolls:KRE (null): "Some evidence" or better 2.55% (51 of 2000) ± 0.35, range 1.94–3.34%; "Clear link" 0.30% (6 of 2000) ± 0.12, range 0.14–0.65%; against the prediction 2.95% (59 of 2000) ± 0.38, range 2.29–3.79%; two-sided p < 0.05 5.50% (110 of 2000) ± 0.51, range 4.58–6.59%; not enough events 0; mean slope -0.0066, mean detectable 0.9086
  payrolls:SPY (null): "Some evidence" or better 4.90% (98 of 2000) ± 0.48, range 4.04–5.94%; "Clear link" 0.55% (11 of 2000) ± 0.17, range 0.31–0.98%; against the prediction 0.00% (0 of 2000) ± 0.00, range 0.00–0.19%; two-sided p < 0.05 4.90% (98 of 2000) ± 0.48, range 4.04–5.94%; not enough events 0; mean slope -0.0033, mean detectable 0.4910
  payrolls:KRE-adjusted (null): "Some evidence" or better 2.30% (46 of 2000) ± 0.34, range 1.73–3.05%; "Clear link" 0.35% (7 of 2000) ± 0.13, range 0.17–0.72%; against the prediction 2.75% (55 of 2000) ± 0.37, range 2.12–3.56%; two-sided p < 0.05 5.05% (101 of 2000) ± 0.49, range 4.17–6.10%; not enough events 0; mean slope -0.0030, mean detectable 0.6888
  any false "Clear link" among the null tests (cpi:QQQ, cpi:SPY, cpi:QQQ-adjusted, payrolls:TLT, payrolls:KRE, payrolls:SPY, payrolls:KRE-adjusted): 2.20% (44 of 2000) ± 0.33, range 1.64–2.94%
  any false "Some evidence" or better among them (reported, no bar): 15.65% (313 of 2000) ± 0.81, range 14.12–17.31%
Power, CPI and TLT at a correlation of about −0.5: 2000 runs, 23 s
  cpi:TLT (with a link): "Some evidence" or better 73.65% (1473 of 2000) ± 0.99, range 71.68–75.53%; "Clear link" 45.20% (904 of 2000) ± 1.11, range 43.03–47.39%; against the prediction 0.00% (0 of 2000) ± 0.00, range 0.00–0.19%; two-sided p < 0.05 73.65% (1473 of 2000) ± 0.99, range 71.68–75.53%; not enough events 0; mean slope -0.2908, mean detectable 0.2870
  cpi:QQQ (null): "Some evidence" or better 2.90% (58 of 2000) ± 0.38, range 2.25–3.73%; "Clear link" 0.45% (9 of 2000) ± 0.15, range 0.24–0.85%; against the prediction 2.65% (53 of 2000) ± 0.36, range 2.03–3.45%; two-sided p < 0.05 5.55% (111 of 2000) ± 0.51, range 4.63–6.64%; not enough events 0; mean slope 0.0014, mean detectable 0.4542
  cpi:SPY (null): "Some evidence" or better 3.00% (60 of 2000) ± 0.38, range 2.34–3.84%; "Clear link" 0.25% (5 of 2000) ± 0.11, range 0.11–0.58%; against the prediction 2.70% (54 of 2000) ± 0.36, range 2.08–3.51%; two-sided p < 0.05 5.70% (114 of 2000) ± 0.52, range 4.77–6.80%; not enough events 0; mean slope 0.0006, mean detectable 0.3306
  cpi:QQQ-adjusted (null): "Some evidence" or better 2.25% (45 of 2000) ± 0.33, range 1.69–3.00%; "Clear link" 0.30% (6 of 2000) ± 0.12, range 0.14–0.65%; against the prediction 2.10% (42 of 2000) ± 0.32, range 1.56–2.83%; two-sided p < 0.05 4.35% (87 of 2000) ± 0.46, range 3.54–5.33%; not enough events 0; mean slope 0.0006, mean detectable 0.2342
  payrolls:TLT (null): "Some evidence" or better 2.85% (57 of 2000) ± 0.37, range 2.21–3.67%; "Clear link" 0.15% (3 of 2000) ± 0.09, range 0.05–0.44%; against the prediction 2.45% (49 of 2000) ± 0.35, range 1.86–3.22%; two-sided p < 0.05 5.30% (106 of 2000) ± 0.50, range 4.40–6.37%; not enough events 0; mean slope 0.0033, mean detectable 0.4218
  payrolls:KRE (null): "Some evidence" or better 2.65% (53 of 2000) ± 0.36, range 2.03–3.45%; "Clear link" 0.50% (10 of 2000) ± 0.16, range 0.27–0.92%; against the prediction 2.15% (43 of 2000) ± 0.32, range 1.60–2.88%; two-sided p < 0.05 4.80% (96 of 2000) ± 0.48, range 3.95–5.83%; not enough events 0; mean slope -0.0024, mean detectable 0.9179
  payrolls:SPY (null): "Some evidence" or better 5.05% (101 of 2000) ± 0.49, range 4.17–6.10%; "Clear link" 1.15% (23 of 2000) ± 0.24, range 0.77–1.72%; against the prediction 0.00% (0 of 2000) ± 0.00, range 0.00–0.19%; two-sided p < 0.05 5.05% (101 of 2000) ± 0.49, range 4.17–6.10%; not enough events 0; mean slope 0.0019, mean detectable 0.4859
  payrolls:KRE-adjusted (null): "Some evidence" or better 2.40% (48 of 2000) ± 0.34, range 1.81–3.17%; "Clear link" 0.35% (7 of 2000) ± 0.13, range 0.17–0.72%; against the prediction 2.55% (51 of 2000) ± 0.35, range 1.94–3.34%; two-sided p < 0.05 4.95% (99 of 2000) ± 0.49, range 4.08–5.99%; not enough events 0; mean slope -0.0041, mean detectable 0.6995
  any false "Clear link" among the null tests (cpi:QQQ, cpi:SPY, cpi:QQQ-adjusted, payrolls:TLT, payrolls:KRE, payrolls:SPY, payrolls:KRE-adjusted): 2.75% (55 of 2000) ± 0.37, range 2.12–3.56%
  any false "Some evidence" or better among them (reported, no bar): 16.75% (335 of 2000) ± 0.83, range 15.18–18.45%
N3, the real design, SPY and TLT linked (about 0.4), QQQ and KRE only through β: 20000 runs, 730 s
  cpi:TLT (with a link): "Some evidence" or better 53.39% (10678 of 20000) ± 0.35, range 52.70–54.08%; "Clear link" 27.05% (5410 of 20000) ± 0.31, range 26.44–27.67%; against the prediction 0.00% (0 of 20000) ± 0.00, range 0.00–0.02%; two-sided p < 0.05 53.39% (10678 of 20000) ± 0.35, range 52.70–54.08%; not enough events 0; mean slope -0.2198, mean detectable 0.2851
  cpi:QQQ (with a link): "Some evidence" or better 41.91% (8381 of 20000) ± 0.35, range 41.22–42.59%; "Clear link" 18.91% (3782 of 20000) ± 0.28, range 18.37–19.46%; against the prediction 0.01% (3 of 20000) ± 0.01, range 0.01–0.04%; two-sided p < 0.05 41.92% (8384 of 20000) ± 0.35, range 41.24–42.61%; not enough events 0; mean slope -0.2933, mean detectable 0.4522
  cpi:SPY (with a link): "Some evidence" or better 54.37% (10875 of 20000) ± 0.35, range 53.68–55.06%; "Clear link" 28.52% (5704 of 20000) ± 0.32, range 27.90–29.15%; against the prediction 0.01% (1 of 20000) ± 0.00, range 0.00–0.03%; two-sided p < 0.05 54.38% (10876 of 20000) ± 0.35, range 53.69–55.07%; not enough events 0; mean slope -0.2551, mean detectable 0.3318
  cpi:QQQ-adjusted (null): "Some evidence" or better 2.37% (473 of 20000) ± 0.11, range 2.16–2.58%; "Clear link" 0.36% (72 of 20000) ± 0.04, range 0.29–0.45%; against the prediction 2.57% (515 of 20000) ± 0.11, range 2.36–2.80%; two-sided p < 0.05 4.94% (988 of 20000) ± 0.15, range 4.65–5.25%; not enough events 0; mean slope -0.0000, mean detectable 0.2329
  payrolls:TLT (with a link): "Some evidence" or better 58.65% (11730 of 20000) ± 0.35, range 57.97–59.33%; "Clear link" 31.96% (6392 of 20000) ± 0.33, range 31.32–32.61%; against the prediction 0.00% (0 of 20000) ± 0.00, range 0.00–0.02%; two-sided p < 0.05 58.65% (11730 of 20000) ± 0.35, range 57.97–59.33%; not enough events 0; mean slope -0.3392, mean detectable 0.4221
  payrolls:KRE (with a link): "Some evidence" or better 30.91% (6182 of 20000) ± 0.33, range 30.27–31.55%; "Clear link" 12.11% (2421 of 20000) ± 0.23, range 11.66–12.56%; against the prediction 0.01% (3 of 20000) ± 0.01, range 0.01–0.04%; two-sided p < 0.05 30.93% (6185 of 20000) ± 0.33, range 30.29–31.57%; not enough events 0; mean slope 0.4807, mean detectable 0.9157
  payrolls:SPY (with a link): "Some evidence" or better 60.59% (12118 of 20000) ± 0.35, range 59.91–61.27%; "Clear link" 34.13% (6827 of 20000) ± 0.34, range 33.48–34.80%; against the prediction 0.00% (0 of 20000) ± 0.00, range 0.00–0.02%; two-sided p < 0.05 60.59% (12118 of 20000) ± 0.35, range 59.91–61.27%; not enough events 0; mean slope 0.3995, mean detectable 0.4914
  payrolls:KRE-adjusted (null): "Some evidence" or better 2.56% (512 of 20000) ± 0.11, range 2.35–2.79%; "Clear link" 0.55% (110 of 20000) ± 0.05, range 0.46–0.66%; against the prediction 2.47% (494 of 20000) ± 0.11, range 2.26–2.69%; two-sided p < 0.05 5.03% (1006 of 20000) ± 0.15, range 4.74–5.34%; not enough events 0; mean slope 0.0014, mean detectable 0.6890
  any false "Clear link" among the null tests (cpi:QQQ-adjusted, payrolls:KRE-adjusted): 0.90% (180 of 20000) ± 0.07, range 0.78–1.04%
  any false "Some evidence" or better among them (reported, no bar): 4.89% (978 of 20000) ± 0.15, range 4.60–5.20%
```
