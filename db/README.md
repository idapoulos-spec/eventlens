# EventLens data store

A small Postgres database (Neon, free plan) that scheduled collectors fill with Kalshi candles and stock bars from an editable watchlist. The app reads it first and falls back to the live APIs. Without the database variables the app fetches everything live, as before, so nothing here is needed to run EventLens.

Status: the Kalshi collector runs every 6 hours in GitHub Actions (see [Collecting Kalshi data](#collecting-kalshi-data)), a health check opens an issue when it stops keeping the store current (see [Collector health](#collector-health)), and with `DATABASE_URL` set the app reads Research's Kalshi history from the store (see [How the app reads it](#how-the-app-reads-it)). **Stock collection is on hold** until Twelve Data confirms its terms allow storing data: the 7 stock rows in the watchlist start inactive, and there's no stock collector yet.

## Set up Neon

You need this only to run against a real database. Tests use an in-memory Postgres (PGlite) and need nothing. Keep every value below in `.env.local` (gitignored). Don't paste one into a chat, an issue, or a commit.

1. **Create the project.** Sign up at [neon.com](https://neon.com) on the Free plan and create a project named `eventlens`. Pick the region **AWS US East 1 (N. Virginia)**, next to Vercel's default `iad1` functions, and the default Postgres version (14 or later is required).
2. **Copy the owner connection string.** On the project dashboard, open **Connect**. Choose branch `production` (Neon's default branch), database `neondb`, and role `neondb_owner`, and turn **Connection pooling off** (migrations need a direct connection). Copy the string into `.env.local`:
   ```
   DATABASE_OWNER_URL=postgresql://neondb_owner:…@ep-….us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require
   ```
3. **Generate the two role passwords straight into `.env.local`**, so they're never shown:
   ```bash
   echo "DATABASE_APP_PASSWORD=$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 40)" >> .env.local
   echo "DATABASE_COLLECTOR_PASSWORD=$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 40)" >> .env.local
   ```
   Passwords must be 32 to 256 letters, digits, `-` or `_`, and the two must differ. Neon requires at least 60 bits of entropy; 40 random letters and digits carry about 238.
4. **Create the roles and tables:**
   ```bash
   pnpm db:migrate
   ```
   It prints role and migration names only, for example `role eventlens_app: created` and `applied 0001_init.sql`. It's safe to rerun: it applies only new migrations and sets both passwords again, so changing a password in `.env.local` and rerunning rotates it.
5. **Build the two role connection strings.** Take the owner string and replace `neondb_owner:<owner password>` with the role and its password:
   - `DATABASE_URL`: `eventlens_app:<DATABASE_APP_PASSWORD>`, on the **pooled** host (add `-pooler` after the endpoint ID, `ep-…-pooler.us-east-1…`, or turn pooling on in **Connect**). Goes in `.env.local`, in Vercel's Production environment variables, marked Sensitive, and as a secret of a GitHub **Environment** named `health`, limited to the `main` branch, for the [health check](#collector-health).
   - `COLLECTOR_DATABASE_URL`: `eventlens_collector:<DATABASE_COLLECTOR_PASSWORD>`. Goes in `.env.local` for local runs, and as a secret of a GitHub **Environment** named `collector`, limited to the `main` branch.
6. **Leave Neon's Data API off** (it's off by default). The database is reachable only with a role's password, over TLS.
7. **Fill it.** Run **Actions → Collect Kalshi → Run workflow** with mode `backfill` once (see [Collecting Kalshi data](#collecting-kalshi-data)). After that the schedule keeps it current.

To try collector or read changes against real data without touching `production`, create a Neon branch (**Branches → New branch** from `production`) and use its connection strings in that worktree's `.env.local`.

## Roles

| Role | Can | Used by |
| --- | --- | --- |
| `neondb_owner` | everything | `pnpm db:migrate`, `pnpm db:watchlist`, from your machine only |
| `eventlens_collector` | read every table; insert and update collected data, runs, and coverage; never delete, never edit the watchlist or schema | the collectors (GitHub Actions, or local runs) |
| `eventlens_app` | read every table | the app on Vercel, and the [collector health check](#collector-health) (GitHub Actions) |

Both roles start each session in UTC, with a statement timeout (app: 5 s; collector: 60 s, and idle transactions end after 60 s).

## Watchlist

```bash
pnpm db:watchlist list --all
pnpm db:watchlist add kalshi_market KXFEDDECISION-26DEC-H0 --intervals 60
pnpm db:watchlist add stock IBM --inactive --note "Waiting on Twelve Data"
pnpm db:watchlist activate stock SPY
pnpm db:watchlist deactivate kalshi_series KXFEDDECISION
pnpm db:watchlist remove stock IBM
```

Kinds are `kalshi_series` (every market in the series, open and settled), `kalshi_event`, `kalshi_market`, and `stock`. Kalshi intervals are candle periods in minutes (`60`, `1440`), stock intervals `30min` and `1day`; both default to all. Deactivating or removing an item keeps what was already collected.

## Collecting Kalshi data

`scripts/collect-kalshi.ts` stores the hourly and daily candles (periods `60` and `1440`) of every market the active watchlist items name, as `eventlens_collector`. Locally it reads `COLLECTOR_DATABASE_URL` from `.env.local`; point that at a Neon branch, not `production`, while trying changes.

```bash
pnpm collect:kalshi                   # incremental, the default
pnpm collect:kalshi --mode backfill
pnpm collect:kalshi --mode repair
```

| Mode | Fetches | When |
| --- | --- | --- |
| `incremental` | Each market from two periods before the end of its coverage to now (a market never fetched, from its open), skipping markets covered through their end; then up to 25 gap windows. | Every 6 hours, on the schedule. |
| `backfill` | Every market's whole history again. A stored candle changes only where Kalshi's values did. | Once after setup, or to fetch everything again. |
| `repair` | Every gap, and nothing else. | When a run ends `partial`. |

- **Where candles come from.** Markets are listed from both Kalshi's live endpoints and its archive, and the list a market comes from says which serves its candles. A market that moves to the archive during a run is fetched from the archive, never recorded as covered and empty.
- **Coverage.** For each period, a market is covered from its open (to the minute) to one period after the later of its close and settlement, or to 5 minutes ago while it's open. Requests span at most 4,800 periods (200 days of hourly candles; the archive allows 5,000), and each window's candles and coverage commit together, so a window that fails leaves a gap for the next run.
- **Runs.** Each run is a row in `collection_runs`: `ok` if no window failed and no gap is left, `partial` otherwise, or `failed` if it stopped early. Requests are paced at 4 a second and retried on rate limits, timeouts, and connection failures. A run still `running` two hours after it started (the workflow stops at 30 minutes) is marked `failed` by the next one.
- **Size.** Collector run 166 on 2026-12-09, the first after KXPAYROLLS joined KXFEDDECISION and KXCPI on the watchlist, logged 1,362 markets with 1,249,054 hourly and 103,122 daily candles: a 234.2 MB database, 220.6 MB of it candles (the free plan allows 1 GB). Each run's log ends with these counts and sizes. On 2026-10-08, with only the 200 KXFEDDECISION markets, it was 83 MB.

### On GitHub Actions

`.github/workflows/collect-kalshi.yml` runs an incremental collection every 6 hours at :23, and any mode on demand from **Actions → Collect Kalshi → Run workflow**. It reads `COLLECTOR_DATABASE_URL` from the `collector` environment, which only `main` can use (step 5 above). Runs never overlap and stop after 30 minutes.

- **Logs are public** (the repository is public): the collector prints counts, tickers, and store sizes only, never prices, rows, URLs, or error messages.
- **Failures email you.** The script exits 1 unless the run is `ok`, so GitHub sends its failed-workflow email.
- **Late or skipped runs** are normal at busy times; the next run catches up. Since early November 2026 GitHub has run only about half of the collector's slots, 1 to 3 hours late; on Dec 1–4 the gaps between runs reached 24 to 29 hours, though every run succeeded. The schedule already avoids the busy top of the hour (:23), so it stays as it is. GitHub turns schedules off after 60 days without activity in a public repository: turn the workflow back on from the Actions tab.

### Collector health

A failed run emails you, but nothing would notice runs that stop, or a run that ends `ok` while a watched series gets nothing (for example when Kalshi lists no markets for it: the run logs it and goes on). `.github/workflows/collector-health.yml` checks the store for that three times a day, at :47 past 01:00, 09:00, and 17:00 UTC (away from the collector's :23; a once-a-day check could be dropped like the collector's slots), and on demand from **Actions → Collector health → Run workflow**.

It's **stale** when either is true, with a window of 36 hours (`lib/collector-health/window.ts`):

1. The last Kalshi run that ended `ok` (any mode or trigger) finished more than 36 hours ago, or there's none.
2. An active Kalshi watchlist item has a market that's **due**, but its coverage ends before the window's start. A market is due when what the collector fetches for it (`targetRange` in `lib/collect/kalshi/ranges.ts`) began before the window's start and runs past it: it's open, or it closed within the window. An item with no stored markets is stale once it was added more than 36 hours ago. Markets that ended before the window aren't checked: gaps in them are the collector's to report (`partial`) and repair.

36 hours stays clear of the 24-to-29-hour gaps GitHub's dropped runs caused in early December, and still means five or six slots in a row produced no good run. Meanwhile the app is fine: Research fetches anything newer than the store live. If the store can't be read (no `DATABASE_URL`, or three failed tries, since Neon may be waking up), the check reports **couldn't check**.

**The issue.** When the store is stale or can't be checked, the workflow opens one issue titled **Collector stale**, assigned to the repo's owner so GitHub notifies them, with the report as its body. While that lasts, each run replaces the body with the latest report, and the run fails, so GitHub's failed-workflow email goes out too. Once the store is fresh again, the next run comments and closes the issue; a later problem opens a new one. A check that couldn't run never closes it. Only an open issue with exactly that title that the workflow itself opened counts, so an issue anyone else opens is never edited or closed.

**Access.** Two jobs, so the database secret and the token that writes issues never share one. `check` reads the store as `eventlens_app` (SELECT only), with `DATABASE_URL` from the GitHub environment `health`, which only `main` can use, and `contents: read`. `issue` has `issues: write` and no database secret. The repository is public, so the log, the run's summary, and the issue hold tickers, counts, run ids, and times only, and a run's own error wording (never prices, rows, URLs, hosts, or a driver's message).

**Setup.** In GitHub, **Settings → Environments → New environment** `health`, with **Deployment branches** set to **Selected branches** `main`. Then, from the checkout whose `.env.local` has `DATABASE_URL`, copy it into the environment's secret without showing it:

```bash
v=$(node --env-file=.env.local -e 'const u=process.env.DATABASE_URL; if(!u){console.error("DATABASE_URL not set"); process.exit(1)} process.stdout.write(u)') && printf %s "$v" | gh secret set DATABASE_URL --env health
```

When you rotate `eventlens_app`'s password, update it in all three places: `.env.local`, Vercel, and this secret.

**By hand.**

```bash
# Locally, read-only, with DATABASE_URL from .env.local. Prints the report.
pnpm exec tsx --env-file-if-exists=.env.local --conditions=react-server scripts/check-collector.ts
pnpm exec tsx --env-file-if-exists=.env.local --conditions=react-server scripts/check-collector.ts --window-hours 1
# On GitHub: a small window opens the issue unless the collector ran within it; the next default run closes it.
gh workflow run "Collector health" -f window_hours=1
```

**In the app.** The footer of the start and analysis page says when the collector last finished a successful run ("Kalshi data last updated: …"), with a note once that's more than 36 hours ago. It's read as `eventlens_app`, kept in memory for 5 minutes, and left out without `DATABASE_URL` or while the read fails. The demo doesn't show it.

**Limits.** If GitHub turns schedules off after 60 days without activity, the check stops with the collector, and only the app's footer note shows it. A new Kalshi event the collector never discovers can't be seen from the database: the check covers stored markets only.

## How the app reads it

With `DATABASE_URL` set, the app reads the store as `eventlens_app` over Neon's HTTP driver. Each query gives up after 2.5 seconds, and a read that fails logs one fixed line (a Postgres error code at most) and the page fetches live instead. Without `DATABASE_URL` every upstream request is the same as before; `lib/history/analysis.test.ts` pins them.

- **Kalshi history.** Research's 97 days of hourly candles (90, plus a week to find the probability in effect at the start) come from the store when its coverage spans them. When only the end is missing, a live request fetches the rest, overlapping the stored candles by 2 hours (live wins); if that fails, Research shows the stored part. Otherwise it fetches live as before. The Sources note says how far stored history reaches. The longer windows (180 days, a year, and the market's whole life, up to 540 days) read the same way, from a week before the market opened, in a separate read that streams to the page after its first render.
- **Settled markets.** A market settled before Kalshi's archive cutoff answers 404 on the live API, so the app uses its stored row (only once it's settled) or Kalshi's archive, and its candles come from the store or the archive.
- **Windows end at the close.** For a closed market, Research's windows count back from its close instead of now, and the stock's bars and the benchmark cover them (`/api/benchmark?symbol=…&end=…`). An analysis still uses at most 5 Twelve Data credits.
- **Whole events.** A Fed decision, monthly CPI, or monthly jobs event's analysis reads its outcomes' rows, their hourly books for 97 days, each one's last usable book before them, and their coverage (`lib/expected/store.ts`), in two round trips; live requests (batched, or the archive) fill what isn't covered. For Fed decisions, `pnpm exec tsx --env-file-if-exists=.env.local --conditions=react-server scripts/check-expected-value.ts` checks the result against the fed-history study, printing counts only.
- **Stock bars** are read from the store when its coverage spans the window. None are stored yet, since stock collection is on hold.

## What's stored

`db/migrations/0001_init.sql` has the details. The rules every writer follows:

- **UTC.** Every time is `timestamptz`. Read `date` columns as text (`trade_date::text`): node-postgres turns a `date` into local midnight.
- **Exact units.** Kalshi prices are integer micro-dollars (`450000` = $0.45) and contract counts integer hundredths (`lib/store/units.ts`). Stock prices are `double precision`.
- **No duplicates.** Candles are keyed by market, period, and end time; bars by instrument, interval, and start. Rewriting a bar changes it only if a value changed, and then sets `updated_at`.
- **Final bars only.** A bar is stored once it has closed (stock bars 5 minutes after, like the benchmark's).
- **Fetch times.** Every row has `fetched_at` and the `run_id` of the run that wrote it. `collection_runs` records each run's requests, Twelve Data credits, and row counts.
- **Gaps come from coverage.** Kalshi writes a candle only when something changes, so a missing candle isn't a gap. Each fetch records the range it covered in `fetch_coverage`; `findGaps` (`lib/store/runs.ts`) returns what no fetch covered.
- **Kalshi's archive.** Markets settled before Kalshi's cutoff (`GET /historical/cutoff`) are only on `/historical`, whose candles name their fields differently and come at most 5,000 to a request (the live endpoint allows 10,000). `lib/kalshi/historical.ts` reads them and `lib/kalshi/candles.ts` normalizes both shapes.

## Adding a migration

Add `db/migrations/0002_what_it_does.sql` (four digits, then lowercase words). Grant the roles what they need on new tables in the same file, since the grants in `0001` cover only the tables that existed then. Applied migrations never change: fix forward with a new file. Run `pnpm test` (it applies every migration to a fresh PGlite), then `pnpm db:migrate`.
