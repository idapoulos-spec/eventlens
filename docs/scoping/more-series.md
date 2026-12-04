# Scoping: more Kalshi series beyond Fed decisions

**Status.** Research only, written 2026-12-04 from `22b7eb7` (v0.18.0). Nothing is built: no collector, database, or app change. Kalshi figures were read on 2026-12-02 and 12-03.

**No stock price was read for this report.** Its sources are Kalshi's public API, the collector's public logs, this repository, and BLS, BEA, Neon, and Kalshi pages.

## Recommendation

**Add KXCPI (monthly headline CPI) in v0.19.0. Add KXPAYROLLS (jobs) after it, as its own release.** With the Fed's 8 meetings, that makes about 32 events a year.

- **KXCPI first.** Its strikes are an even 0.1 points apart, so it gives a clean single number. It's liquid, and its expected value moves about as often as the Fed's.
- **KXPAYROLLS second.** It's released on a different day, so its events are new rather than repeats. Its strikes are uneven and open-ended, so it needs a written rule for them first.
- **Not KXCPIYOY or KXCPICORE.** They come out in the same report as KXCPI, so they add no release days.

## 1. Candidates

Every series below is a ladder of "above X" markets that Kalshi marks as **not** mutually exclusive. Several can resolve YES.

- **Volume** is the median number of contracts per event over the last 12 settled events.
- **Open interest** and **spread** are from the next event to close, on 2026-12-02. Spread is for the strike nearest 50¢.
- **Strikes per event** leaves out a few early events, which had as few as 1.
- For comparison, a Fed decision has 36.5M contracts of volume and 21.7M of open interest.

| Series | Strikes per event | Events since | Per year | Volume | Open interest | Spread | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **KXCPI**, monthly CPI | 5–15, every 0.1 | 67, Jun 2021 | 12 | 821k | 562k | 1¢ | **First** |
| **KXPAYROLLS**, jobs added | 7–19, uneven | 46, Mar 2023 | 12 | 614k | 115k | 2¢ | **Second** |
| **KXCPIYOY**, yearly CPI | 8–27, every 0.1 | 49, Nov 2022 | 12 | 933k | 1,278k | 1¢ | Skip: same report as KXCPI |
| **KXCPICORE**, monthly core CPI | 4–16, every 0.1 | 56, Jun 2022 | 12 | 136k | 237k | 1¢ | Skip: same report, noisier history |
| **KXU3**, unemployment rate | 6–14, every 0.1 | 65, Jul 2021 | 12 | 461k | 274k | 1¢ | Later: rarely moves |
| **KXGDP**, advance GDP | 4–16, every 0.5 | 26, Jun 2021 | 4 | 312k | 12k | 6¢ | Later: coarse |
| **KXPCECORE**, core PCE | 4–8, every 0.1 | 28, monthly since Nov 2024 | 12 | 54k | 2k | 6¢ | Skip: **thin** |
| **KXPCEHEAD**, headline PCE | 8, every 0.1 | 4, Sep 2026 | 12 | 14k | 4k | 1¢ | Skip: **thin**, too new |

**Also looked at:**
- **Exact-value markets** (KXECONSTATCPI, KXECONSTATCPIYOY, KXECONSTATU3) are mutually exclusive, so today's formula would fit them. They're thin (55k–178k) and start in December 2025. They're useful as a cross-check on the ladder.
- **KXJOBLESSCLAIMS** is weekly, but thin (16k per event).

### Release times

- **All of them come out at 8:30 AM ET,** an hour before the stock market opens. BLS publishes CPI and jobs, and BEA publishes GDP and PCE.
- **Kalshi normally stops trading at 8:25–8:29 AM ET.** Section 3 has the exceptions.

### History and backfill

**The existing backfill path can fetch all of them.** It lists a series on both the live and archive endpoints, and both returned every series here, including old tickers such as `CPI-21JUN`.

**Usable history is shorter than full history.** I sampled every fifth event that closed before November 2025, and checked how often an expected value could be computed in its last 28 days:

| | Sampled | 2021–22 | 2023–24 | 2025 |
| --- | --- | --- | --- | --- |
| KXCPI | 11 events | 90–100% | 20–100% | 100% |
| KXPAYROLLS | 7 events | not listed | 86–100% | 100% |
| KXU3 | 11 events | 51–100% | 0–100% | 98–100% |

The 2021 events have only 1–3 strikes, too few for a real expected value.

**Gaps and odd events:**
- **KXCPIYOY has no October 2026 event.** BLS never published October 2025 CPI, so there's no 12-month change to bet on.
- **September 2025 CPI** came out on October 24, 9 days after Kalshi's market closed.
- **KXCPI-25OCT settled at 0.2%, though BLS never published that month's CPI.** It and KXCPI-25NOV, the next release, shouldn't be pooled with normal months.
- **Duplicates:** KXCPICORE-25DEC and -25DECT, and KXGDP-27JAN28 and -27JAN30.

## 2. Does the expected value carry over?

**Yes, with a different formula.** The Fed's value averages exclusive outcomes whose chances add up to about 1. A ladder's chances don't, so today's code would refuse it (`mapEvent` returns `not_exclusive`).

For a ladder with evenly spaced strikes, where p is the chance of being above each strike:

> expected value = lowest strike + Σ (gap to the next strike × p)

The top strike uses one more step as its gap.

| Series | Expected value | Unit | Clean single number? |
| --- | --- | --- | --- |
| KXCPI, KXCPICORE | Expected monthly change | % | Yes |
| KXCPIYOY | Expected yearly inflation | % | Yes |
| KXU3 | Expected unemployment rate | % | Yes |
| KXPCECORE, KXPCEHEAD | Expected monthly change | % | Yes, but thin |
| KXPAYROLLS | Expected jobs added | thousands | **Only with a rule** for uneven gaps and the open-ended ends |
| KXGDP | Expected annualized growth | % | **Roughly:** 0.5-point gaps, though GDP is reported to 0.1 |

**Two rules a ladder needs:**
- **Order check.** The chance of being above a higher strike can't be higher. When it is, by more than 5¢, the value is missing. This is common far from the release: 1,186 of 2,160 hours for KXCPI-26JUL.
- **Quiet near-certain strikes.** Today a market with no recent quote counts as 0 if it was last at 5¢ or less. A ladder also needs the mirror image: it counts as 1 if it was last at 95¢ or more.

### Jump sizes

Jumps per event over its last 90 days, for the last 10 settled events. Hourly counts cover trading hours only.

| | Jump size (hourly / daily) | Hourly jumps | Daily jumps |
| --- | --- | --- | --- |
| Fed today | 0.5 / 2 bp | 4–28 | 2–13 |
| KXCPI | 0.01 / 0.03 points | 2–37 | 1–21 |
| KXPAYROLLS | 1k / 5k jobs | 6–17 | 2–6 |
| KXU3 | 0.01 / 0.03 points | 0–6 | 0–3 |

**A sensible size exists for KXCPI.** KXU3 moves too rarely for hourly results.

These figures come from a one-off prototype that isn't in the repository. It used the app's own quote rules. A committed script re-measures them before any default is set. Per-event numbers are in the appendix.

## 3. Findings that change the build

1. **The signal isn't Fed-only today.** Every analysis card includes it (`components/plain/summary.ts:420`), so a single `KXCPI-…` market can already say "Leans Buy". Only the track record is Fed-only.
2. **8:30 releases fall outside hourly Research,** which leaves out overnight moves. Only daily results include the stock's reaction at the open, so CPI pages should default to daily.
3. **Kalshi doesn't always close before the release.** The app ends the expected value at the first close, so the published number could leak in. The value must stop at the official release time instead.

   | Event | Released (ET) | Kalshi closed |
   | --- | --- | --- |
   | KXGDP-26OCT30 | Oct 29, 8:30 AM | 11:13 AM |
   | KXPAYROLLS-26JAN, KXU3-26JAN | Feb 11, 8:30 AM | 10:00 AM |
   | KXCPIYOY-26MAR | Apr 10, 8:30 AM | 9:00 AM |

   The last 34 KXCPI events all closed at 8:25 or 8:29.
4. **Existing tests use KXCPI as an unsupported event.** `lib/scan/candidates.test.ts` expects a scan to pick one KXCPI market. Once KXCPI has an expected value, those cases need another series. They aren't golden tests.

## 4. Where the code assumes "Fed"

| Area | Where | Assumption | What a new series needs |
| --- | --- | --- | --- |
| Registry | `lib/expected/series.ts` | One series, its ticker pattern, "bp" | An entry with its own unit, decimals, jump sizes, and wording |
| Reading outcomes | `lib/expected/mapping.ts` | Cut/hike labels, 25 bp steps, exclusive outcomes | A strike reader that checks the strike, label, title, and rules agree |
| The formula | `lib/expected/engine.ts` | Chances add up to 0.80–1.20 | A separate ladder formula; this file stays as it is |
| Loading and end time | `lib/expected/load.ts` | The first close is the decision | A release calendar |
| Event rows | `lib/expected/analysis.ts` | Each outcome has a share of the total | Differences between neighboring strikes |
| **The 0.5 bp jump size** | `lib/analytics/variable.ts` | 0.5 bp hourly, 2 bp daily | Its own sizes, defined outside `lib/analytics/` |
| Event page | `components/event/` | "A cut is negative", cut/hike colors, one YES winner, 1 decimal | Series wording, colors, and decimals |
| Bottom line | `components/plain/summary.ts`, `signal.ts`, `glossary.ts` | "The expected rate change", "one usual Fed move", sizes per 25 bp | Series wording and a sensible size step (0.1 points for CPI) |
| **Front meeting** | `lib/track-record/periods.ts` | Fed meetings at most 70 days apart | Nothing: only the track record uses it |
| **Track record** | `lib/track-record/`, `components/plain/trackRecord.ts` | 29 past Fed decisions | Nothing: frozen |
| Scan | `lib/scan/candidates.ts`, `components/scan/link.ts`, `components/report/scanReport.ts` | Only Fed events get an expected value; KXFEDDECISION is the default | Copy; the registry does the rest |
| Search and page copy | `lib/kalshi/search.ts`, `app/page.tsx`, `components/TickerForm.tsx`, `components/scan/ScanPage.tsx`, `lib/validation.ts` | "Fed decision event ticker" | Copy |
| **Collector config** | The `watchlist` table | One Kalshi series, KXFEDDECISION | One row, no code |

### The signal's rules S1–S10

The rules are frozen, and non-Fed markets won't run them. None names the Fed, but two depend on its numbers:

| Rules | Depends on |
| --- | --- |
| S1–S7 | Nothing Fed-specific: lead-lag results and evidence ratings |
| S8 | The stock market's 4 PM close |
| **S9** | The **0.5 bp jump size**, compared with a move rounded to **1 decimal**. A 0.01-point CPI move would round to 0.0 |
| S10 | Whatever S1–S9 let through |

## 5. Costs and limits

| | KXCPI | KXPAYROLLS |
| --- | --- | --- |
| Neon storage per year | about 35 MB | up to about 75 MB |
| Extra time per collector run | about 15 s | similar |
| One-time backfill | about 40 MB, 7 minutes | not estimated |

- **Neon storage.** The collector's log on 2026-12-02 put the database at 91.8 MB. Neon's own meter may read higher, such as 120 MB. The free plan allows 1 GB, so there's room for years.
- **How it's estimated.** Stored candles take about 162 bytes each. KXCPI wrote about 13,800 hourly candles per event over its last 10 events. Each run also adds a small coverage row per open market. KXPAYROLLS is higher because Kalshi listed 2026 a year ahead.
- **GitHub Actions.** The repository is public, so standard runners are free. The real limit is the collector's 30-minute timeout.
- **Kalshi.** The collector sends at most 4 requests a second, against about 20 allowed. Opening a CPI event page takes 3–4 Kalshi history requests when the store can't answer, up from 2.
- **Twelve Data.** Unchanged: the same credits per analysis, and no stored prices.
- **No new secret or database role.**

## 6. Stock pairings

Chosen by economic reasoning only and written here before any stock data is looked at. No correlation was computed.

| Series | Stocks | Why |
| --- | --- | --- |
| KXCPI | TLT, QQQ | Higher inflation pushes interest rates up. That lowers long bond prices and weighs most on growth stocks. |
| KXPAYROLLS | TLT, KRE | Strong hiring also pushes rates up. Regional banks' lending income and loan losses depend on rates and jobs. |

## 7. Build plan for v0.19.0: KXCPI only

1. **Signal gate.** Every non-Fed market shows the signal panel in a muted state instead of a lean ([section 8](#8-decided-the-signal-on-non-fed-markets)). Fed pages stay identical.
2. **Collector and backfill.** No code change. You add the row with the owner login, and the next scheduled run fetches the whole history on its own:
   ```bash
   pnpm db:watchlist add kalshi_series KXCPI --intervals 60,1440
   ```
   Then check that run's log for counts, gaps, and size.
3. **Expected value.** New `lib/expected/ladder.ts` and `lib/expected/releases.ts`. Cross-check the result against the exact-value markets.
4. **Jump sizes.** A committed, Kalshi-only script measures them. They're fixed in writing before any stock data is loaded.
5. **Analysis pages.** The event page, charts, bottom line, search, scan, and reports use the series' own wording. CPI defaults to daily.
6. **Tests.** New fixtures only, plus the scan test cases from section 3. Golden tests, their figures, and their inputs are never re-pinned.
7. **Simulations.** None are planned, because no statistic changes. If one does, or if `lib/analytics/` is edited, the Simulations job must pass on the branch tip. Until CPI-like data is simulated, the card says its evidence rating wasn't checked for CPI.
8. **Release.** README, version 0.19.0, then the merge and tag steps in AGENTS.md.

**Not in v0.19.0:** how stocks react to a CPI surprise at the open. That's a new statistic, so it needs its own pre-registration and simulations.

### Constraints

- The signal's rules and its track record stay Fed-only and frozen. No other market gets leans until a separate pre-registered validation is done.
- Stock pairings are fixed before any data is looked at.
- No stored or displayed stock prices beyond today's Twelve Data rules.
- Golden tests and figures are never re-pinned.
- The app stays read-only on the database, and `.env.local` is never opened.
- `lib/store/`, `db/migrations/0001_init.sql`, `lib/kalshi/historical.ts`, and `lib/kalshi/candles.ts` stay frozen.

## 8. Decided: the signal on non-Fed markets

**Decided on 2026-12-04. Not built yet.** On every non-Fed market, the signal panel stays but is muted. It reads:

> Signal: not available for this market. It has only been tested on Fed decisions.

The analysis, evidence meter, and bottom line stay as they are.

**What the build needs:**
- **What counts as a Fed decision:** KXFEDDECISION events and their markets, and the older FEDDECISION ones. Other rate markets, such as KXFED, are muted. The check can't be "has an expected value", because KXCPI will have one too.
- **What the muted panel leaves out:** the label, evidence level, reason, chips, track record, and rules. The signal's background check doesn't run either.
- **Keep "not financial advice" on the card.** Today only the signal panel says it. The muted panel keeps the second half of that line: "Not financial advice; markets can move for reasons this tool doesn't measure."
- **Fix text that mentions the signal.** The Research footer and the report's caveats say "the experimental signal above leans on those patterns". On non-Fed markets they drop that part and still say it isn't a prediction or financial advice.
- **Reports** show the same muted text.
- **Frozen files stay frozen.** The check goes in the page code, not `lib/analytics/signal.ts`. It's an optional setting, so existing tests keep their inputs and golden tests keep their figures.
- **New tests:** a KXCPI market and a recession market show the muted panel, and Fed events and markets show the full one.

## Appendix: per-event numbers

Last 90 days before each event's close. "Hours compared" are trading hours with an expected value at both ends. "Out of order" counts hours dropped by the order check, out of up to 2,160.

**KXCPI**

| Event | Hours compared | Hourly ≥ 0.01 | Hourly ≥ 0.02 | Daily ≥ 0.03 | Out of order |
| --- | --- | --- | --- | --- | --- |
| 26JAN | 132 | 3 | 2 | 1 of 22 | 5 |
| 26FEB | 176 | 2 | 1 | 2 of 26 | 99 |
| 26MAR | 208 | 19 | 6 | 10 of 34 | 52 |
| 26APR | 303 | 28 | 6 | 7 of 44 | 157 |
| 26MAY | 372 | 37 | 15 | 21 of 59 | 46 |
| 26JUN | 367 | 37 | 14 | 11 of 60 | 44 |
| 26JUL | 169 | 16 | 5 | 3 of 24 | 1,186 |
| 26AUG | 274 | 12 | 7 | 8 of 41 | 772 |
| 26SEP | 261 | 18 | 10 | 7 of 38 | 487 |
| 26OCT | 360 | 24 | 4 | 6 of 59 | 91 |

**KXPAYROLLS**

| Event | Hours compared | Hourly ≥ 1k | Hourly ≥ 2k | Daily ≥ 5k | Out of order |
| --- | --- | --- | --- | --- | --- |
| 26JAN | 376 | 8 | 3 | 3 of 63 | 17 |
| 26FEB | 360 | 10 | 5 | 3 of 58 | 50 |
| 26MAR | 303 | 14 | 8 | 6 of 47 | 5 |
| 26APR | 347 | 14 | 6 | 4 of 55 | 42 |
| 26MAY | 357 | 12 | 3 | 3 of 53 | 26 |
| 26JUN | 316 | 7 | 4 | 6 of 48 | 250 |
| 26JUL | 347 | 17 | 6 | 5 of 52 | 63 |
| 26AUG | 249 | 13 | 4 | 2 of 37 | 48 |
| 26SEP | 331 | 12 | 4 | 2 of 46 | 129 |
| 26OCT | 360 | 6 | 1 | 3 of 57 | 156 |

## Sources

- BLS: [CPI schedule](https://www.bls.gov/schedule/news_release/cpi.htm), [jobs report schedule](https://www.bls.gov/schedule/news_release/empsit.htm), [the 2025 shutdown and CPI](https://www.bls.gov/cpi/additional-resources/2025-federal-government-shutdown-impact-cpi.htm), [revised release dates](https://www.bls.gov/bls/2025-lapse-revised-release-dates.htm)
- BEA: [release schedule](https://www.bea.gov/news/schedule/next-year), [GDP, 3rd quarter 2026](https://www.bea.gov/news/2026/gdp-advance-estimate-3rd-quarter-2026)
- Neon: [plans](https://neon.com/docs/introduction/plans)
- Kalshi: [rate limits](https://docs.kalshi.com/getting_started/rate_limits)
