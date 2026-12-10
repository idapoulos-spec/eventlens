// Opens, updates, or closes the "Collector stale" issue from the health check's result
// (.github/workflows/collector-health.yml; db/README.md, "Collector health").
//
//   pnpm exec tsx scripts/collector-issue.ts
//
// Reads the check job's outputs STATUS (fresh, stale, or unknown) and REPORT (Markdown), TRIGGER (the
// workflow's event), and GitHub's GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER,
// GITHUB_SERVER_URL, and GITHUB_RUN_ID from the environment. Exits 1 unless the collector is current,
// so the run fails and GitHub emails too. Prints issue numbers and actions only.

import { buildReport } from "@/lib/collector-health/report";
import { GitHubError, gitHubIssues, syncStaleIssue } from "@/lib/collector-health/issue";
import { STALE_AFTER_MS } from "@/lib/collector-health/window";

const log = (line: string) => console.log(`[collector-issue] ${line}`);
const env = (name: string) => process.env[name]?.trim() || null;

const STATUSES = ["fresh", "stale", "unknown"] as const;
type Status = (typeof STATUSES)[number];

async function main(): Promise<number> {
  let status = env("STATUS") as Status | null;
  let report = process.env.REPORT?.trim() ?? "";
  if (!status || !STATUSES.includes(status) || !report) {
    // The check job died before it had a result (a failed install, a cancelled step).
    if (env("TRIGGER") !== "schedule") {
      console.error("[collector-issue] The check ended without a result. On a manual run the issue is left as it is.");
      return 1;
    }
    status = "unknown";
    report = buildReport({ status, checkedAt: Date.now(), windowMs: STALE_AFTER_MS, problem: "The check job ended without a result." }).markdown;
  }

  const token = env("GITHUB_TOKEN");
  const repository = env("GITHUB_REPOSITORY");
  if (!token || !repository) {
    console.error("[collector-issue] GITHUB_TOKEN and GITHUB_REPOSITORY must be set.");
    return 1;
  }
  const server = env("GITHUB_SERVER_URL");
  const runId = env("GITHUB_RUN_ID");
  const body = server && runId ? `${report}\n\nFrom [Collector health run ${runId}](${server}/${repository}/actions/runs/${runId}).` : report;

  const result = await syncStaleIssue(gitHubIssues({ token, repository, apiUrl: env("GITHUB_API_URL") ?? undefined }), {
    status,
    report: body,
    assignee: env("GITHUB_REPOSITORY_OWNER"),
  });
  log(result.action === "none" ? `${status}: no open issue, nothing to do` : `${status}: issue #${result.issue} ${result.action}`);
  return status === "fresh" ? 0 : 1;
}

main()
  .catch((err: unknown) => {
    // GitHubError messages name the request and status only; anything else, its name only.
    console.error(`[collector-issue] failed: ${err instanceof GitHubError ? err.message : err instanceof Error ? err.name : "error"}`);
    return 1;
  })
  .then((code) => {
    process.exitCode = code;
  });
