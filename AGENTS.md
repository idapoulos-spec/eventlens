<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Working in parallel

The data store (see `db/README.md`) was built on parallel branches, one per area below, each in its own git worktree, after the foundation branch (`feat/store-foundation`) merged. Stay inside your area. If you need a change anywhere else, don't make it: stop and describe the change you need.

**History (2026-12-09).** The data store's parallel build is over: areas A and C merged in v0.9.0 on 2026-10-09. Area B, stock collection, is still **on hold** until Twelve Data confirms storing its data is allowed. Only the rules about working side by side ended with the build: staying inside an area, the ownership table below, only area C changing what existing exports do, "Everything else is shared", and not editing `README.md`, `package.json`, or `pnpm-lock.yaml` on a parallel branch. Every other rule in this file still applies as written, including the frozen contracts, the tests, file-path imports, the dependency rule, Neon branches and secrets, the Twelve Data limits, the dev servers, CI, and merging and tagging.

### File ownership (history)

| Area | Dev port | Owns |
| --- | --- | --- |
| A. Kalshi collection | 3001 | new `lib/collect/kalshi/`, `scripts/collect-kalshi.ts`, `.github/workflows/collect-kalshi.yml` |
| B. Stock collection (**on hold** until Twelve Data confirms storing its data is allowed) | 3002 | new `lib/collect/stocks/`, `lib/market-data/history.ts`, `scripts/collect-stocks.ts`, `.github/workflows/collect-stocks.yml` |
| C. App read path | 3003 | new `lib/history/`; edits to `lib/kalshi/client.ts`, `lib/market-data/twelve-data.ts`, `lib/market-data/benchmark.ts`, `components/Dashboard.tsx`, and the Research panel's data loading |

- **Tests** go next to the code they test and belong to that code's area. Test against mocked `fetch` and the in-memory store (`createTestDb()` in `lib/store/test-db.ts`), not the live APIs or Neon.
- **Contracts are frozen:** `db/migrations/0001_init.sql` (tables, units, and grants), `lib/store/` (connections, the `Sql` interface, migrations, runs and coverage, the watchlist, units), `lib/kalshi/historical.ts`, and `lib/kalshi/candles.ts`. All three areas build against them at the same time. A schema change is a new migration, agreed before anyone writes it.
- **Import from file paths** (`@/lib/kalshi/historical`, `@/lib/store/runs`), not the `index.ts` barrels, so no branch edits a barrel.
- **`lib/market-data/` and `lib/kalshi/`** also serve the dashboard. A and B add files there; only C changes what existing exports do.
- **Everything else is shared.** Import it, don't edit it. That includes `components/TickerForm.tsx`, `app/page.tsx`, `proxy.ts`, `lib/auth/`, `lib/analytics/`, the other `lib/*.ts` helpers, config files, `.github/workflows/ci.yml`, and this file.
- **Don't edit `README.md`, `package.json`, or `pnpm-lock.yaml`** on a parallel branch: nearly every branch would touch them, so they would conflict on every merge. The README is updated once after the branches merge. If you need a dependency, don't install it; say which one and why.
- **Each area gets its own Neon branch** for trying collectors or reads against a real database (Neon → Branches → New branch from `main`). Never point a parallel branch at the production database.
- **Secrets stay in `.env.local`.** Never print a connection string, password, or API key, and never ask for one in chat. Collector logs in GitHub Actions are public (the repo is public): log counts and tickers only, never prices, rows, or URLs.

### Twelve Data limits

- The free plan allows **8 requests a minute and 800 a day**. Every worktree uses the same key from `.env.local`, so those limits cover all parallel branches together, not each one.
- One analysis costs 3 requests (1 if the same stock was analyzed in the last 60 seconds), plus 2 for Research's SPY benchmark when the server doesn't have it in memory (it's kept until its next 30-minute bar settles). Picking another benchmark costs 2 more. Four branches each running one analysis a minute already exceeds the limit. When the quota runs out, the stock panel shows "Twelve Data rate limit reached": that's the shared quota, not your code.
- Test against mocked `fetch` (see `lib/market-data/twelve-data.test.ts` and `lib/kalshi/client.test.ts`), not the live APIs, and never call them in a loop or script while developing. The scheduled collectors are the exception: they pace their requests and cap the credits each run spends.
- Count every Twelve Data request, search included, as at least 1 credit. Stock search must not call Twelve Data on every keystroke.
- The app's rate limiters keep counts in each server's memory, so each dev server has its own budget. They don't protect the shared key.

### Dev servers

Each area runs its dev server on its own port from the table (3001–3003); 3000 stays free for `main`:

```bash
pnpm dev -p 3001
```

Next.js runs only one `next dev` per directory (a second one exits with "Another next dev server is already running"), so each dev server needs its own worktree. A new worktree has no `node_modules` or `.env.local` (both are gitignored): run `pnpm install` and copy `.env.local` from the main checkout.

Before pushing, run `pnpm lint`, `pnpm test`, and `pnpm build`. CI (`.github/workflows/ci.yml`) runs the same three on every push and pull request, except pushes to Dependabot's `dependabot/**` branches, which their pull request's run checks. The slow simulations (`pnpm test:sim`, files named `*.sim.test.ts`) run in their own jobs, one per file ("Simulation (<file>)"), all at once, about 16 minutes in all. A final job named "Simulations" passes only when every one of them passed. They run always on pushes to `main`, nightly, and on manual dispatch, and on other branches only when the branch changes one of their inputs, listed in `.github/simulation-inputs.txt` (`package.json` counts unless only its `"version"` changed). Otherwise they all show as skipped, "Simulations" included, with the reason in a notice on the run's page. Run them locally too when you change the statistics. If the statistics start importing a file the list doesn't cover, `lib/analytics/simulation-inputs.test.ts` fails: add the file to the list.

## Merging and tagging

Run each step as its own command, and check it before the next. Never chain a tag onto the merge command (with `&&` or `;`, or in the same script):

1. On the branch, set `package.json`'s `"version"` to the release's `X.Y.Z` if it isn't already (reports name the version and commit of the build), commit, and push.
2. If the branch changes any of the simulations' inputs (`bash scripts/simulations-needed.sh origin/main <branch>` exits 0 and names them), the Simulations job must have **passed** on the commit you will merge, the branch's tip after step 1's push. It fails when any per-file Simulation job failed, timed out, or was cancelled. Find that commit's CI run (`gh run list --branch <branch> --workflow CI`; its `headSha` must equal `git rev-parse <branch>`) and check `gh run view <id>`. Failed, cancelled, or still running blocks the merge. Skipped is fine only when the branch changes none of the inputs, as the run's "Simulations needed?" notice says. To run them on a branch without pushing, use `gh workflow run CI --ref <branch>`.
3. Merge (`git merge --no-ff <branch>`, with the message from a file via `-F <file>`: `-F -` doesn't read stdin, so the merge fails).
4. Verify the merge succeeded: `git log -1` on `main` shows the new merge commit, and `git rev-parse HEAD` is that commit.
5. Push `main`.
6. Only then create the tag `vX.Y.Z`, matching `package.json`'s version, on that commit (`git tag -a vX.Y.Z -F <file> <merge commit>`) and push it.

On 2026-10-21 a failed merge (`-F -`) was followed by a chained `git tag` and `git push`, which tagged and published the previous `main` commit; the tag had to be deleted and re-created.
